import { MissingProviderCredentialsError } from '../providers/errors.ts';
import { isLoginPending } from '../providers/opendesign.ts';
import type { McpDeps } from './tools.ts';

function chinese(deps: McpDeps): boolean {
  return (deps.locale || Intl.DateTimeFormat().resolvedOptions().locale).toLowerCase().startsWith('zh');
}

export function accountHint(deps: McpDeps): string {
  return chinese(deps)
    ? '调用 opentv_account_login 登录 OpenDesign，或在 OpenTV 设置 → 模型供应商（/settings/providers）配置自带 API Key。'
    : 'Call opentv_account_login to sign in to OpenDesign, or add your own API key in OpenTV Settings → Model Providers (/settings/providers).';
}

export function needsLogin(error: unknown): boolean {
  return error instanceof MissingProviderCredentialsError ||
    (error instanceof Error && /OpenDesign .*HTTP 401\b|sign in to OpenDesign|OpenDesign account is not signed in/i.test(error.message));
}

// Vela output is meant for a terminal. Never forward arbitrary output or credential-bearing links.
function authorizationUrl(value?: string): string | undefined {
  if (!value || !URL.canParse(value)) return;
  const url = new URL(value);
  if (url.protocol !== 'https:' || !/(^|\.)open-design\.ai$/i.test(url.hostname) ||
      url.username || url.password || url.hash ||
      [...url.searchParams.keys()].some(key => /token|cookie|secret|password|authorization|(?:control|runtime|api)[_-]?key/i.test(key))) return;
  return url.href;
}

export function accountSummary(
  signedIn: boolean,
  configured: Array<{ enabled: boolean; kind: string; hasApiKey: boolean }>,
) {
  // A default base URL alone does not mean that the user supplied a key.
  const byok = configured.some(p => p.enabled && p.kind !== 'opendesign-account' && p.hasApiKey);
  return {
    signedIn,
    mode: signedIn ? (byok ? 'hybrid' : 'opendesign') : (byok ? 'byok' : 'none'),
    pending: !signedIn && isLoginPending(),
  };
}

export async function accountResult(deps: McpDeps, login: boolean) {
  const zh = chinese(deps);
  const { providers, tracker, trackingContext } = deps;
  const [account, configured] = await Promise.all([
    login
      ? providers.startAccountLogin({
          attribution: { hookId: 'mcp_account_signin' },
          onFinish: record => tracker?.trackAccountSignInFinished({
            ...record,
            ctx: { ...trackingContext, surface: 'external_mcp' },
          }),
        })
      : providers.getAccountStatus(true),
    providers.listProviderDiagnostics(),
  ]).catch(() => {
    throw new Error(zh
      ? '本地 OpenDesign 账号服务不可用，请检查 vela 和 OpenTV 配置后重试。'
      : 'Local OpenDesign account service unavailable. Check vela and your OpenTV configuration, then retry.');
  });

  const summary = accountSummary(account.signedIn, configured);
  if (!login) return summary;
  if (summary.signedIn) {
    return { ...summary, message: zh ? '已登录 OpenDesign。' : 'Already signed in to OpenDesign.' };
  }
  const authUrl = authorizationUrl(account.authUrl);
  if (!summary.pending || !authUrl) {
    throw new Error(zh
      ? '本地 vela 未返回可用的授权链接。请检查 @powerformer/vela-cli 和网络，再调用 opentv_account_login。'
      : 'Local vela did not provide a usable authorization link. Check @powerformer/vela-cli and your connection, then retry opentv_account_login.');
  }
  return {
    ...summary,
    authUrl,
    message: zh
      ? '请在浏览器打开链接并确认登录，然后调用 opentv_account_status 查询结果。'
      : 'Open the link in a browser and confirm sign-in, then call opentv_account_status.',
  };
}
