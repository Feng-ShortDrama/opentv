import errors from '../../../shared/local-image-errors.json' with { type: 'json' };
import type { Locale } from './locale.ts';

// Saved jobs and canvas nodes retain only the server message.
export function localImageMessage(message: string | undefined, locale: Locale) {
  if (!message) return;
  for (const copy of Object.values(errors)) {
    if (message.endsWith(copy['en-US']) || Object.values(copy).includes(message)) return copy[locale];
  }
}
