import assert from 'node:assert/strict';
import { it } from 'node:test';
import { rendererPolicy } from '../server/renderer-policy.ts';

it('allows the desktop application only on DSH-managed embedded pages', () => {
  const env = { OPENTV_HOST: 'dsh', OPENTV_DSH_PORT: '56661' };
  const ancestors = (embed: boolean, config = env) =>
    rendererPolicy('', undefined, embed, undefined, config).split('frame-ancestors ')[1]?.split(';')[0];
  const local = 'http://127.0.0.1:56661 http://localhost:56661';
  assert.equal(ancestors(true), local + ' dsh-app://app');
  assert.equal(ancestors(true, { ...env, OPENTV_HOST: '' }), local);
  assert.equal(ancestors(false), "'none'");
  assert.equal(ancestors(true, { ...env, OPENTV_DSH_PORT: 'bad' }), "'none'");
});
