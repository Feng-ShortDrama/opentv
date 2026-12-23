import copy from './imagineart-failure.json' with { type: 'json' };

export function byokBalanceMessage(provider: string, zh: boolean) {
  return copy.balance[zh ? 'zh' : 'en'].replace('{provider}', provider);
}

// Inspect the server's first failed node, never a provider mentioned in another provider's detail.
const workflow = /^\d+ 个节点失败，跳过 \d+ 个依赖节点。请重试 .*? · /s;
const insufficient = /\binsufficient[_\s]*(?:balance|credits?|quota)\b/i;

export function imagineArtFailure(message: string) {
  const raw = message.trim().replace(workflow, '');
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
