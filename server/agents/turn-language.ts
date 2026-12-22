import type { AgentMessage } from '../../shared/types.ts';
import { parseUiLocale, type UiLocale } from '../../shared/ui-preferences.ts';
import cues from './turn-language.json' with { type: 'json' };
import english from './turn-summary.en-US.json' with { type: 'json' };
import japanese from './turn-summary.ja-JP.json' with { type: 'json' };
import korean from './turn-summary.ko-KR.json' with { type: 'json' };
import chinese from './turn-summary.zh-CN.json' with { type: 'json' };

export type TurnLocale = Exclude<UiLocale, 'system'>;

const translations = { 'zh-CN': chinese, 'en-US': english, 'ja-JP': japanese, 'ko-KR': korean };
const names = { 'zh-CN': 'Chinese', 'ja-JP': 'Japanese', 'ko-KR': 'Korean', 'en-US': 'English' };

export function concreteLocale(value: unknown) {
  const locale = parseUiLocale(value);
  return locale === 'system' ? undefined : locale;
}

export type LanguageInput = Pick<AgentMessage, 'content' | 'attachments' | 'choiceCardResponse'>;

// Older Studio clients submitted a translated sentence even for an empty composer.
export function attachmentOnly({ content, attachments }: LanguageInput) {
  if (!attachments?.length) return false;
  const files = attachments.map(file => file.name);
  return !content.trim() || cues.attachmentPrompts.some(({ text, separator }) =>
    content === text.replace('{files}', () => files.join(separator)));
}

function authoredText(input: LanguageInput) {
  if (!input.choiceCardResponse) return input.content;
  const [heading, ...lines] = input.content.split('\n');
  if (!cues.choiceHeaders.includes(heading)) {
    return input.content;
  }
  const notes = lines.indexOf('');
  if (notes >= 0) {
    const text = lines.slice(notes + 1).join('\n').replace(/^(?:补充说明：|Additional notes: )/u, '').trim();
    if (text) return text;
  }
  return '';
}

export function userLanguageText(input: LanguageInput, history: AgentMessage[]) {
  const current = authoredText(input);
  if (current || !input.choiceCardResponse) return current;
  for (let index = history.length - 1; index >= 0; index--) {
    const message = history[index];
    if (message.role !== 'user') continue;
    const text = authoredText(message);
    if (text) return text;
  }
  return '';
}

export function turnLanguage(query: string, fallback: TurnLocale) {
  const text = query.replace(/https?:\/\/[^\s，。！？]+|```[\s\S]*?```|`[^`]*`|"[^"]*"|‘[^’]*’|“[^”]*”|「[^」]*」|『[^』]*』|《[^》]*》|^\s*>[^\n]*|@[^\s，。]+/gmu, ' ')
    // A path may touch the request. A slash between words is not itself a path.
    .replace(/(?<![\w.:-])(?:[\w.:-]+[/\\])+[\p{L}\d_.-]+\.[a-z][a-z0-9]{1,7}\b/giu, ' ')
    .replace(/(?<![\w.:-])(?:[\w.:-]+[/\\])+[\w.-]+/gu, ' ')
    .replace(/(?<![\p{L}\d_])[\p{L}\d_-]+\.[a-z][a-z0-9]{1,7}\b/giu, file =>
      // A bare Han filename and a request joined to it have no word boundary.
      file.match(/^(?:请|帮我|把|看看|修改|编辑|打开|处理|用)/u)?.[0] ?? ' ');
  const locale = explicitLanguage(text) ?? detectLanguage(text, fallback);
  const instruction = [
    'Output language: honor an explicit language request first, otherwise follow the language of the current user_query alone.',
    `If unclear (only a link, model name or attachment), use ${names[fallback]} (${fallback}). Likely output language: ${names[locale]} (${locale}).`,
    'For choice_card_response, ignore generated headings and options. Follow additional user notes or keep the preceding request language if there are no notes.',
    'Ignore the language of examples, history, tool results and source material. Use the output language consistently for replies, update_plan steps, progress, confirmations, choice card labels, errors, final summaries and newly authored content including canvas names, node titles, storyboards and descriptions.',
    'Preserve user-supplied scripts, dialogue and prompts verbatim unless explicitly asked to translate them. Keep tool names, schema keys, IDs and model names unchanged.',
  ].join(' ');
  return { locale, instruction, copy: translations[locale] };
}

function explicitLanguage(text: string): TurnLocale | undefined {
  const lower = text.toLowerCase();
  const compact = lower.replace(/\s+/g, '');
  const verbs = cues.replyVerbs;
  for (const locale of Object.keys(cues.languageNames) as TurnLocale[]) {
    const { en, zh, ja, ko } = cues.languageNames[locale];
    if (verbs.en.some(prefix => lower.includes(prefix + en))
      || zh.some(name => verbs.zh.some(verb => compact.includes(name + verb)))
      || verbs.ja.some(verb => compact.includes(ja + verb))
      || verbs.ko.some(verb => compact.includes(ko + verb))) return locale;
  }
}

function detectLanguage(text: string, fallback: TurnLocale): TurnLocale {
  // A request before a source label (e.g. "Keep this dialogue: …") is itself prose.
  // A bare leading label ("Prompt: …") leaves the following text as the request.
  const [prefix] = text.split(/\b(?:dialogue|script|prompt):/i, 1);
  const request = prefix.trim() || text;
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(request)) return 'ja-JP';
  if (/\p{Script=Hangul}/u.test(request)) return 'ko-KR';
  if (/\p{Script=Han}/u.test(request)) return 'zh-CN';

  // A model identifier or standalone model name carries no language preference.
  if (/^(?:[\w.-]*[\d_-][\w.-]*|(?:nano banana|seedance)(?: [\d.]+)?(?: pro)?)$/i.test(request.trim())) return fallback;
  return /\b[a-z]+\b/i.test(request) ? 'en-US' : fallback;
}
