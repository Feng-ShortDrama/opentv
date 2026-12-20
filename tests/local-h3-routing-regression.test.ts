import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routedH3Model } from '../server/providers/local-video-models.ts';

const local = { id: 'local-minimax-h3', kind: 'local-video', enabled: true } as const;

test('local H3 aliases route without providerId when compatible text providers are enabled', () => {
  const providers = [local, { id: 'openai', kind: 'openai-compatible', enabled: true } as const];
  for (const alias of ['local-h3', 'local-h3-ref', 'minimax-h3-local']) {
    assert.equal(routedH3Model(providers, alias)?.ownerId, undefined);
  }
});

test('media-capable compatible aliases remain ambiguous without an explicit route', () => {
  const providers = [local, {
    id: 'ark', kind: 'openai-compatible', enabled: true,
    customModels: [{ id: 'local-h3', modality: 'video' }],
  } as const];
  assert.throws(() => routedH3Model(providers, 'local-h3'), /Ambiguous local alias/);
});
