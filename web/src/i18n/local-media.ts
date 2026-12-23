import errors from '../../../shared/local-image-errors.json' with { type: 'json' };
import videoErrors from '../../../shared/local-video-errors.json' with { type: 'json' };
import type { Locale } from './locale.ts';

const messages = [...Object.values(errors), ...Object.values(videoErrors)];

// Saved jobs and canvas nodes retain only the server message.
export function localMediaMessage(message: string | undefined, locale: Locale) {
  if (!message) return;
  for (const copy of messages) {
    if (Object.values(copy).includes(message)) return copy[locale];
    for (const hint of Object.values(copy)) {
      if (message.endsWith(' · ' + hint)) return message.slice(0, -hint.length) + copy[locale];
    }
  }
}
