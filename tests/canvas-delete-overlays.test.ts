import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import { VALID_MP4_BUFFER } from './fixtures/media.ts';
import { thumbnailServer } from './fixtures/thumbnail-server.ts';
import { answerAppConfirmation } from './helpers/app-confirmation.ts';
import { launchBrowser, resolveChromeBinary } from './helpers/browser.ts';

async function openCanvas(t: TestContext, scene: 'stage3d' | 'preview' | 'pair' | 'editor' | 'confirmation') {
  const executablePath = resolveChromeBinary();
  if (!executablePath || !existsSync('web/dist/index.html')) {
    t.skip('Requires Chrome and npm run build');
    return;
  }
  const { store, project, canvas: initial, listen } = await thumbnailServer(t);
  const canvas = scene === 'confirmation'
    ? await store.createCanvas(project.id, { agentSource: { canvasId: initial.id, revision: initial.revision! } })
    : initial;
  const output = scene === 'preview' ? await store.saveAssetBuffer(project.id, {
    filename: 'preview.mp4', buffer: VALID_MP4_BUFFER, category: 'final', kind: 'video',
  }) : undefined;
  await store.addNode(project.id, canvas.id, {
    id: 'first', type: scene === 'stage3d' ? 'stage3d' : 'editor', position: { x: 100, y: 160 },
    data: { label: 'First', ...(output && { outputAssets: [output], status: 'completed' }) },
  });
  if (scene === 'pair') {
    await store.addNode(project.id, canvas.id, {
      id: 'second', type: 'editor', position: { x: 555, y: 160 }, data: { label: 'Second' },
    });
  }
  const { url } = await listen(0, '127.0.0.1');
  const browser = await launchBrowser(t, { executablePath, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage();
  page.setDefaultTimeout(12_000);
  await page.setViewport({ width: 1600, height: 960 });
  await page.goto(url + '/projects/' + project.id + '/canvas/' + canvas.id + '?lang=en');
  const first = '.react-flow__node[data-id="first"]';
  if (scene !== 'pair') {
    await page.locator(first + ' .otv-node-eyebrow-title').click();
    await page.waitForSelector(first + '.selected');
  }
  const expectPreserved = async () => {
    const ids = scene === 'pair' ? ['first', 'second'] : ['first'];
    const selected = await page.$$eval('.react-flow__node.selected', nodes =>
      nodes.map(n => n.getAttribute('data-id')).sort());
    assert.deepEqual(selected, ids);
    assert.deepEqual((await store.getCanvas(project.id, canvas.id)).nodes.map(n => n.id), ids);
  };
  return { page, first, expectPreserved };
}

test('3D Director keeps the selected stage on the canvas when Delete is pressed', async t => {
  const fixture = await openCanvas(t, 'stage3d');
  if (!fixture) return;
  const { page, expectPreserved } = fixture;
  await page.locator('[data-testid="open-director-3d-btn"]').click();
  const mode = '[data-testid="d3d-mode-director"]';
  await page.waitForSelector(mode, { visible: true });
  await page.focus(mode);
  await expectPreserved();
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Escape');
  await page.waitForSelector(mode, { hidden: true });
  await expectPreserved();
});

test('an open confirmation protects the canvas when the document receives Delete', async t => {
  const fixture = await openCanvas(t, 'confirmation');
  if (!fixture) return;
  const { page, expectPreserved } = fixture;
  await page.locator('.otv-composer-settings-btn').click();
  await page.locator('button[data-composer-mode="auto"]').click();
  await page.waitForSelector('[data-testid="app-confirmation"]', { visible: true });
  await expectPreserved();
  // Simulate focus falling outside the portal while its buttons are changing.
  for (const type of ['keydown', 'keyup']) {
    await page.evaluate(eventType => {
      document.body.dispatchEvent(new KeyboardEvent(eventType, { key: 'Delete', code: 'Delete', bubbles: true }));
    }, type);
  }
  await answerAppConfirmation(page, 'cancel');
  await expectPreserved();
});

test('media lightbox protects the selected node even when focus falls back to the document', async t => {
  const fixture = await openCanvas(t, 'preview');
  if (!fixture) return;
  const { page, first, expectPreserved } = fixture;
  await page.hover(first + ' .otv-video-stage');
  await page.locator('[aria-label="Expand preview"]').click();
  const player = 'video.otv-lightbox-media';
  await page.waitForSelector(player, { visible: true });
  await page.focus(player);
  await expectPreserved();
  await page.$eval(player, video => (video as HTMLVideoElement).blur());
  assert.ok(await page.evaluate(() => document.activeElement === document.body));
  await page.keyboard.press('Delete');
  await page.focus(player);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Escape');
  await page.waitForSelector(player, { hidden: true });
  await expectPreserved();
});

test('focused canvas links, menu items, options, dialogs and media controls keep their deletion keys', async t => {
  const fixture = await openCanvas(t, 'editor');
  if (!fixture) return;
  const { page, expectPreserved } = fixture;
  for (const kind of ['a', 'menuitem', 'option', 'dialog', 'video', 'audio']) {
    const control = await page.evaluateHandle(name => {
      const element = document.createElement(['a', 'video', 'audio'].includes(name) ? name : 'div');
      if (element instanceof HTMLAnchorElement) element.href = '#';
      else if (element instanceof HTMLMediaElement) element.controls = true;
      else element.setAttribute('role', name);
      element.tabIndex = 0;
      document.querySelector('.otv-flow-wrap')!.append(element);
      element.focus();
      return element;
    }, kind);
    assert.ok(await control.evaluate(el => el === document.activeElement), kind);
    await page.keyboard.press('Delete');
    await page.keyboard.press('Backspace');
    await control.evaluate(el => el.remove());
    await expectPreserved();
  }
});

test('video editor deletion keys preserve the canvas selection rectangle', async t => {
  const fixture = await openCanvas(t, 'pair');
  if (!fixture) return;
  const { page, first, expectPreserved } = fixture;
  await page.locator('.react-flow__node[data-id="second"]').hover();
  const pane = await page.$eval('.react-flow__pane', el => el.getBoundingClientRect().toJSON());
  await page.mouse.move(pane.left + 50, pane.top + 60);
  await page.mouse.down();
  await page.mouse.move(pane.right - 50, pane.bottom - 100, { steps: 10 });
  await page.mouse.up();
  const selection = '.react-flow__nodesselection-rect';
  await page.waitForSelector(selection);
  await expectPreserved();
  // Enter on the node would end React Flow's box selection before the editor opens.
  await page.$eval(first + ' [data-testid="open-video-editor-btn"]', el => (el as HTMLButtonElement).click());
  const workbench = '[data-testid="video-editor-workbench"]';
  await page.waitForSelector(workbench, { visible: true });
  assert.ok(await page.$(selection));
  await page.focus('[data-testid="close-video-editor-btn"]');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Escape');
  await page.waitForSelector(workbench, { hidden: true });
  await expectPreserved();
  assert.ok(await page.$(selection), 'The box selection must remain active');
});
