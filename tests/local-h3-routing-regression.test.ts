import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routedH3Model } from '../server/providers/local-video-models.ts';
import type { ProviderConfig } from '../shared/types.ts';

const local = { id: 'local-minimax-h3', name: 'Local H3', kind: 'local-video', enabled: true } as ProviderConfig;

test('local H3 aliases route without providerId when compatible text providers are enabled', () => {
  const providers: ProviderConfig[] = [local, { id: 'openai', name: 'OpenAI', kind: 'openai-compatible', enabled: true } as ProviderConfig];
  for (const alias of ['local-h3', 'local-h3-ref', 'minimax-h3-local']) {
    assert.equal(routedH3Model(providers, alias)?.ownerId, undefined);
  }
});

test('media-capable compatible aliases remain ambiguous without an explicit route', () => {
  const providers: ProviderConfig[] = [local, {
    id: 'ark', name: 'Ark', kind: 'openai-compatible', enabled: true,
    customModels: [{ id: 'local-h3', modality: 'video' }],
  } as ProviderConfig];
  assert.throws(() => routedH3Model(providers, 'local-h3'), /Ambiguous local alias/);
});
