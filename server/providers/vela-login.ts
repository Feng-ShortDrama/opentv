import { AUTH_STAGES, type AuthStage, type LoginError } from '../../shared/account-login.ts';

// Vela 0.1.14 emits these frames alongside human-readable output. Never retain
// the original line, user code, or any unknown field in the result.
export class VelaLoginProgress {
  stage?: AuthStage;
  browserFailed = false;
  failure?: LoginError;
  private legacyFailure?: LoginError;

  read(line: string, attemptId: string): void {
    const prefix = 'OPEN_DESIGN_AMR_AUTH_STAGE\t';
    if (line.startsWith(prefix)) {
      if (line.length > 4096) return;
      try {
        const frame = JSON.parse(line.slice(prefix.length));
        if (frame?.schema_version !== 1 || frame.auth_attempt_id !== attemptId ||
            !AUTH_STAGES.includes(frame.stage) || !['started', 'success', 'failed'].includes(frame.result)) return;
        this.stage = frame.stage;
        if (frame.result !== 'failed') return;
        switch (frame.error_kind) {
          case 'browser_open_error': this.browserFailed = true; break; // Polling continues.
          case 'oauth_denied': this.failure = 'cancelled'; break;
          case 'oauth_timeout': this.failure = 'timeout'; break;
          case 'network_error':
          case 'credential_persist_error':
          case 'invalid_state': this.failure = frame.error_kind; break;
          default: this.failure = 'runtime';
        }
      } catch { /* Ignore malformed frames. */ }
      return;
    }
    // Older CLIs and the npm launcher share exit 1. Match only known diagnostics.
    if (/Vela CLI (?:binary package .* is not installed or is incomplete|is not packaged for)|spawnSync .*\b(?:ENOENT|EACCES|ENOEXEC)\b/i.test(line)) {
      this.legacyFailure = 'vela_binary_missing';
    } else if (/device authorization (?:was )?cancelled|oauth_denied/i.test(line)) {
      this.legacyFailure = 'cancelled';
    } else if (/device authorization (?:expired|timed out)|oauth_timeout/i.test(line)) {
      this.legacyFailure = 'timeout';
    } else if (/credentials were issued but could not be saved/i.test(line)) {
      this.legacyFailure = 'credential_persist_error';
    } else if (/could not open browser automatically/i.test(line)) {
      this.browserFailed = true;
    } else if (/start device authorization:|poll device authorization token:|connection refused|no such host|network is unreachable/i.test(line)) {
      this.legacyFailure = 'network_error';
    }
  }

  exitError(code: number | null, signal: NodeJS.Signals | null): LoginError {
    if (this.failure || this.legacyFailure) return this.failure ?? this.legacyFailure!;
    if (code === 126 || code === 127) return 'vela_binary_missing';
    if (code === 130 || signal === 'SIGINT') return 'cancelled';
    if (code === 124) return 'timeout';
    return this.browserFailed ? 'browser_open_error' : 'runtime';
  }
}

export interface PendingLoginState {
  id: string;
  previous?: { tokenHash: string; runtimeHash?: string };
  cleanup: Promise<void>;
  progress: VelaLoginProgress;
  authUrl?: string;
  error?: LoginError;
  stop: (reason: LoginError) => void;
}

export function loginFields(login: PendingLoginState) {
  return {
    loginPending: true, loginId: login.id,
    ...(login.authUrl ? { authUrl: login.authUrl } : {}),
    ...(login.progress.browserFailed ? { browserOpenFailed: true } : {}),
  };
}
