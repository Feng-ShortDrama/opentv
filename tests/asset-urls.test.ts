import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import JSZip from 'jszip';
import { buildAssetUrl } from '../shared/asset-urls.ts';
import type { AssetRef, CanvasNode } from '../shared/types.ts';
import { exportProjectZip, importProjectZip } from '../server/projects/archive.ts';
import { ProjectStore } from '../server/projects/store.ts';

const external = ['http://example.org/a', 'https://example.org/b', 'blob:example', 'data:image/png;base64,YQ=='];
const relativePath = 'assets/images/片段 + 100%.png';
const legacyUrl = `/api/projects/old/assets/file?path=${encodeURIComponent(relativePath)}`;

test('asset URLs use the current project and API base exactly once', () => {
  const expected = `/api/opentv/projects/new%20id/assets/file?path=${encodeURIComponent(relativePath)}`;
  for (const asset of [
    relativePath,
    legacyUrl,
    { relativePath, url: '/api/projects/old/assets/file?path=stale' },
    { relativePath: '', url: legacyUrl },
  ]) {
    assert.equal(buildAssetUrl('new id', asset, '/api/opentv'), expected);
  }
  for (const url of external) {
    assert.equal(buildAssetUrl(null, { relativePath, url }), url);
    assert.equal(buildAssetUrl('new', url), url);
  }
});

function imageNode(ref: AssetRef): CanvasNode {
  return {
    id: 'image', type: 'image', position: { x: 0, y: 0 },
    data: {
      label: 'Image', nodeType: 'image', status: 'completed',
      inputAssets: [ref, ...external.map((url) => ({ ...ref, url }))],
      outputAssets: [ref],
      takeHistory: [{ id: 'take', createdAt: ref.createdAt, prompt: '', outputAssets: [ref] }],
    },
  };
}

test('local URLs stay out of project and index writes, including legacy edits and zip round trips', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'opentv-asset-urls-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new ProjectStore(root);
  const ref: AssetRef = {
    id: 'ref', relativePath, url: legacyUrl, kind: 'image', name: 'image', createdAt: new Date().toISOString(),
  };
  const { project, canvas } = await store.createProject({ name: 'Example', initialNodes: [imageNode(ref)] });
  const file = project.canvases[0].file;
  const canvasPath = path.join(project.rootDir, file);
  const indexPath = path.join(project.rootDir, 'assets-index.json');
  assert.doesNotMatch(await readFile(canvasPath, 'utf8'), /\/api\//);
  const asset = await store.saveAssetBuffer(project.id, { filename: 'image.png', buffer: Buffer.from('image') });
  assert.equal(asset.url, buildAssetUrl(project.id, asset.relativePath));
  assert.doesNotMatch(await readFile(indexPath, 'utf8'), /\/api\//);
  const copy = await store.importAssetFile(project.id, path.join(project.rootDir, asset.relativePath), {
    filename: 'copy.png',
  });
  assert.doesNotMatch(await readFile(indexPath, 'utf8'), /\/api\//);

  // Simulate an old project before its first save, including a URL-only reference.
  const old = { ...asset, url: buildAssetUrl('old', asset.relativePath) };
  const oldCanvas = JSON.stringify({ ...canvas, nodes: [imageNode({ ...old, relativePath: '' })] });
  const oldIndex = JSON.stringify({ [asset.relativePath]: old, [copy.relativePath]: { ...copy, url: external[1] } });
  await writeFile(canvasPath, oldCanvas);
  await writeFile(indexPath, oldIndex);
  const reopened = new ProjectStore(root);
  const loaded = await reopened.getCanvas(project.id);
  assert.equal(loaded.nodes[0].data.outputAssets![0].relativePath, asset.relativePath);
  assert.equal(loaded.nodes[0].data.outputAssets![0].url, undefined);
  assert.equal((await reopened.listProjectAssets(project.id)).find((a) => a.id === copy.id)?.url, external[1]);

  const { buffer } = await exportProjectZip(reopened, project.id);
  const zip = await JSZip.loadAsync(buffer);
  for (const name of [file, 'assets-index.json']) {
    assert.doesNotMatch(await zip.file('example/' + name)!.async('string'), /\/api\//);
  }
  assert.equal(await readFile(canvasPath, 'utf8'), oldCanvas);
  await reopened.updateCanvas(project.id, canvas.id, { name: 'Saved' }, { expectedRevision: loaded.revision });
  await reopened.registerExistingAsset(project.id, copy.relativePath);
  const saved = await new ProjectStore(root).getCanvas(project.id);
  assert.equal(saved.nodes[0].data.outputAssets![0].relativePath, asset.relativePath);
  assert.equal(JSON.parse(await readFile(indexPath, 'utf8'))[asset.relativePath].id, asset.id);
  assert.doesNotMatch(await readFile(canvasPath, 'utf8'), /\/api\//);
  assert.doesNotMatch(await readFile(indexPath, 'utf8'), /\/api\//);

  zip.file('example/' + file, oldCanvas);
  zip.file('example/assets-index.json', oldIndex);
  for (const archive of [buffer, await zip.generateAsync({ type: 'nodebuffer' })]) {
    const imported = await importProjectZip(store, archive);
    const { id, rootDir } = imported.project;
    assert.notEqual(id, project.id);
    const data = imported.canvas.nodes[0].data;
    assert.deepEqual(data.inputAssets!.slice(1).map((a) => a.url), external);
    assert.equal(data.takeHistory![0].outputAssets![0].relativePath, asset.relativePath);
    assert.equal(buildAssetUrl(id, data.outputAssets![0]), buildAssetUrl(id, asset.relativePath));
    assert.equal(await readFile(path.join(rootDir, asset.relativePath), 'utf8'), 'image');
    assert.doesNotMatch(await readFile(path.join(rootDir, file), 'utf8'), /\/api\//);
    const index = await readFile(path.join(rootDir, 'assets-index.json'), 'utf8');
    assert.doesNotMatch(index, /\/api\//);
    assert.equal(JSON.parse(index)[copy.relativePath].url, external[1]);
  }
});
