import assert from 'node:assert/strict';
import test from 'node:test';
import type { AssetRef, CanvasNode } from '../shared/types.ts';
import { exportPlan, fileStem } from '../web/src/components/modals/exportPlan.ts';

function node(type: 'audio' | 'video' | 'image' | 'editor', x: number, y: number, ...ids: string[]): CanvasNode {
  const outputAssets = ids.map((id): AssetRef => ({
    id, kind: type === 'editor' ? 'video' : type, name: id, relativePath: id,
    url: '', createdAt: '', durationSec: 5,
  }));
  return {
    id: type + x, type, position: { x, y },
    data: { nodeType: type, label: type, status: 'idle', outputAssets },
  };
}

test('preview follows canvas order and omits prior exports and empty shots', () => {
  const nodes = [
    node('video', 20, 10, 'b'), node('video', 10, 15, 'a'), node('video', 0, 100, 'c'),
    node('video', 90, 10), node('audio', 0, 0, 'voice'), node('editor', 80, 10, 'old'),
    node('image', 1, 1, 'frame'),
  ];
  const plan = exportPlan(nodes);
  assert.deepEqual(plan.sources.map(a => a.id), ['a', 'b', 'c']);
  assert.equal(plan.duration, 15);
  assert.equal(plan.missing, 1);
  assert.equal(plan.audioCount, 1);
  assert.equal(plan.editors.length, 1);
  assert.equal(nodes[0].position.x, 20);
});

test('fallback uses one still per image node for three seconds each', () => {
  const blank = node('video', 0, 0);
  assert.deepEqual(exportPlan([blank, node('editor', 100, 0, 'old')]).sources, []);
  const plan = exportPlan([blank, node('image', 1, 0, 'a', 'alternate'), node('image', 2, 0, 'b')]);
  assert.deepEqual(plan.sources.map(a => a.id), ['a', 'b']);
  assert.equal(plan.duration, 6);
});

test('local names keep Unicode, omit the MP4 extension and strip path separators', () => {
  assert.equal(fileStem(' 赛博长安/第二版.MP4 '), '赛博长安-第二版');
  assert.equal(fileStem(' .mp4 '), '');
  assert.equal(fileStem('...'), '');
});
