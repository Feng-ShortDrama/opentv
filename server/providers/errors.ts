export class MissingProviderCredentialsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MissingProviderCredentialsError';
  }
}

export class VideoRecoveryAccessError extends Error {
  readonly status: 401 | 403;

  constructor(status: 401 | 403) {
    super(status === 401
      ? 'Sign in to recover the video / 请登录后取回视频'
      : 'Switch to the original account and workspace / 请切回原账号和工作区');
    this.name = 'VideoRecoveryAccessError';
    this.status = status;
  }
}
