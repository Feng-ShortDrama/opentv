import assert from 'node:assert/strict';
import { it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { controlCatalog, instrumentControls } from '../scripts/control-catalog.ts';
import { currentActionId, withAction } from '../web/src/tracking/control.ts';
import { extractRequestTrackingContext } from '../server/tracking.ts';

it('maps static control sites uniquely, excluding dynamic values', () => {
  const rows = controlCatalog();
  assert.ok(rows.some(row => row.tag === 'Button'));
  assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
  const input = '<><button data-testid={privateId}>{secret}</button><button/><div role="tab"/></>';
  const { controls, code } = instrumentControls(input, 'test.tsx');
  assert.equal(controls.length, 3);
  assert.doesNotMatch(JSON.stringify(controls), /privateId|secret/);
  assert.equal(code.replace(/ data-otv-control="[a-f0-9]{12}" data-tracert-spm-c="control" data-tracert-spm-d="[a-f0-9]{12}"/g, ''), input);
});

it('scopes action IDs to synchronous dispatch and accepts only UUID headers', async () => {
  const id = randomUUID();
  const parse = (value: string) => extractRequestTrackingContext(new Request('http://localhost', {
    headers: { 'X-OpenTV-Action-Id': value },
  })).actionId;
  assert.equal(parse(id), id);
  assert.equal(parse('user-supplied-name'), undefined);
  await withAction(id, async () => {
    assert.equal(currentActionId(), id);
    await Promise.resolve();
    assert.equal(currentActionId(), undefined);
  });
});
