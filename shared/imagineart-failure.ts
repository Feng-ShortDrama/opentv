import copy from './imagineart-failure.json' with { type: 'json' };

export function byokBalanceMessage(provider: string, zh: boolean) {
  return copy.balance[zh ? 'zh' : 'en'].replace('{provider}', provider);
}

const workflow = /^\d+ 个节点失败，跳过 \d+ 个依赖节点。请重试 .*? · /s;
const insufficient = /\binsufficient[_\s]*(?:balance|credits?|quota)\b/i;

// Labels may contain several separators. Stop at the first error, before any
// provider quoted in its detail. A provider name alone can be part of a title.
function workflowReason(message: string) {
  const prefix = workflow.exec(message);
  if (!prefix) return message;
  let offset = prefix[0].length;
  for (const part of message.slice(offset).split(' · ')) {
    if (/^ImagineArt (?:submit error \(\d{3}\)|catalog (?:HTTP|could not)|submission (?:result|outcome)|poll (?:HTTP|failed)|output download failed|generation (?:failed|cancelled|canceled|error|expired)|(?:image|video) generation )/.test(part)) {
      return message.slice(offset);
    }
    if (/^(?:OpenDesign|WaveSpeed|AtlasCloud|fal\.ai)\b|\b(?:HTTP\s*\d{3}|error\b|failed\b|failure\b|insufficient[_\s]|timeout\b)|失败[:：]|错误[:：]/i.test(part)) break;
    offset += part.length + ' · '.length;
  }
  return '';
}

export function imagineArtFailure(message: string) {
  const raw = workflowReason(message.trim());
  if (!raw.startsWith('ImagineArt ')) return;
  if (/^ImagineArt catalog HTTP 402\b/.test(raw) ||
      /^ImagineArt catalog could not be loaded, .*; nothing was submitted\. \(ImagineArt catalog HTTP 402\b/.test(raw)) {
    return 'balance';
  }
  // Match the provider's rejection boundary. A 408, 409 or 5xx may have created an order.
  const submit = /^ImagineArt submit error \((4\d\d)\)(?::|$)/.exec(raw);
  if (submit && submit[1] !== '408' && submit[1] !== '409') {
    if (submit[1] === '402' || insufficient.test(raw)) return 'balance';
    return;
  }
  if (/checks the same generation/.test(raw)) return 'lookup';
  if (/may already have been charged|^ImagineArt submission (?:result is|outcome) unknown/.test(raw) ||
      (/^ImagineArt (?:poll |output download |generation |submit error |(?:image|video) generation )/.test(raw) &&
        (insufficient.test(raw) || /\bHTTP\s*402\b|\(402\)|timed out/i.test(raw)))) return 'order';
}

export function imagineArtFailureMessage(raw: string, zh: boolean) {
  const failure = imagineArtFailure(raw);
  if (failure === 'balance') return byokBalanceMessage('ImagineArt', zh);
  if (failure) return copy[failure][zh ? 'zh' : 'en'];
}
