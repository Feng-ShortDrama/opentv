const messages = {
  not_signed_in: 'Sign in to OpenDesign GO first.',
  key_missing: 'The account has no runtime key.',
  unsupported: 'This agent or model is unavailable.',
  conflict: 'The configuration changed. Preview again.',
  preview_expired: 'Preview expired. Preview again.',
  write_failed: 'Could not read, update or verify the configuration.',
  link_failed: 'Could not load models from Link.',
  invalid_request: 'Invalid request.',
  forbidden: 'Only local same-origin requests are allowed.',
};

export class SwitchError extends Error {
  code: keyof typeof messages;

  constructor(code: keyof typeof messages) {
    super(messages[code]);
    this.code = code;
  }
}
