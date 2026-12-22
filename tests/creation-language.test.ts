import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import JSZip from 'jszip';
import { importProjectZip } from '../server/projects/archive.ts';
import { ProjectStore } from '../server/projects/store.ts';
import { TemplateStore } from '../server/projects/templates.ts';

for (const [locale, canvas, director] of [
  ['en-US', 'Canvas', 'AI Director'], ['zh-CN', '画布', 'AI 导演台'],
  ['ja-JP', 'キャンバス', 'AI監督'], ['ko-KR', '캔버스', 'AI 감독'],
]) {
  test(`new content follows ${locale} without rewriting previous names`, async t => {
    const root = await mkdtemp(join(tmpdir(), 'creation-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const store = new ProjectStore(root, { settingsLocale: async () => 'ko-KR' });
    const templates = new TemplateStore(join(root, 'templates.json'), { env: 'off' });
    const result = await templates.instantiateProject(store, 'tpl-short-drama-9x16', { locale });
    assert.equal(result.canvas.name, canvas + ' 1');
    assert.equal(result.canvas.nodes.find(n => n.type === 'director')?.data.label, director);
    const { project } = await store.createProject({ name: 'Test', initialCanvasName: '画布 2' });
    const archive = new JSZip().file('project.json', JSON.stringify({ ...project, canvases: [] }));
    const imported = await importProjectZip(store, await archive.generateAsync({ type: 'nodebuffer' }), { locale });
    assert.equal(imported.canvas.name, canvas + ' 1');
    assert.equal(imported.project.canvases[0].name, imported.canvas.name);
    const next = await store.createCanvas(project.id, { locale });
    assert.equal(next.name, canvas + ' 3');
    assert.equal((await store.getProject(project.id)).canvases[0].name, '画布 2');
    assert.equal((await store.createCanvas(project.id)).name, '캔버스 4');
    assert.equal((await new ProjectStore(root).creationNames()).canvasName(), 'Canvas 1');
  });
}
