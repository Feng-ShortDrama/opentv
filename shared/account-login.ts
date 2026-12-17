export const LOGIN_TIMEOUT_MS = 5 * 60_000;

export const LOGIN_ERRORS = [
  'cancelled', 'timeout', 'network_error', 'browser_open_error', 'credential_persist_error',
  'vela_binary_missing', 'invalid_authorization_url', 'invalid_state', 'runtime',
] as const;
export type LoginError = typeof LOGIN_ERRORS[number];

export const AUTH_STAGES = [
  'attempt_started', 'device_auth_create_result', 'activation_ready', 'browser_open_result',
  'device_authorization_result', 'token_exchange_result', 'credential_persist_result',
] as const;
export type AuthStage = typeof AUTH_STAGES[number];
