import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { createServer } from '../server/index.ts';
import { missingAccountRequirement } from '../shared/account-models.ts';
import {
  computeQuickSpawnPosition,
  getDefaultNodeDimensions,
} from '../shared/canvas-graph.ts';
import { canConnectPorts, getQuickSpawnOptions } from '../shared/canvas-ports.ts';
import {
  modelMatchesMediaMode,
  selectMediaModel,
} from '../shared/model-capabilities.ts';
import { CURATED_MODELS } from '../shared/model-presets.ts';
import type { CanvasNode, ModelDescriptor, NodeType, ProviderConfig } from '../shared/types.ts';
import {
  computeQuickConnectPosition,
  computeSpawnPickerPosition,
} from '../web/src/components/canvas/quickConnectPosition.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const WEB_DIST_DIR = path.join(REPO_ROOT, 'web', 'dist');

function resolveChromePath(): string | null {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter((p): p is string => Boolean(p));
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function makeNode(
  id: string,
  type: NodeType,
  x: number,
  y: number,
  label = id,
): CanvasNode {
  return {
    id,
    type,
    position: { x, y },
    data: {
      label,
      nodeType: type,
      status: 'idle',
    },
  };
}

describe('OPEND-7072 Quick-Connect positioning, clamping & provider-safe model routing', () => {
  it('computes collision-free downstream and upstream spawn positions across siblings, tall cards & stage3d', () => {
    const anchor = makeNode('txt-1', 'text', 400, 240);
    const measured: Record<string, { width?: number; height?: number }> = {
      'txt-1': { width: 292, height: 122 },
    };

    // 1. First downstream sibling lands cleanly to the right of anchor
    const pos1 = computeQuickSpawnPosition([anchor], anchor, 'downstream', 'image', measured);
    assert.deepEqual(pos1, { x: 400 + 292 + 110, y: 240 });

    // 2. Second downstream sibling avoids overlapping the 1st sibling (height 198 + 48px gap)
    const child1 = makeNode('img-1', 'image', pos1.x, pos1.y);
    measured['img-1'] = { width: 236, height: 198 };
    const pos2 = computeQuickSpawnPosition([anchor, child1], anchor, 'downstream', 'video', measured);
    assert.equal(pos2.x, pos1.x);
    assert.equal(pos2.y, 240 + 198 + 48);
    assert.ok(pos2.y >= pos1.y + 198 + 48);

    // 3. Unrelated tall node sitting in the target column is also dodged
    const child2 = makeNode('vid-1', 'video', pos2.x, pos2.y);
    measured['vid-1'] = { width: 236, height: 420 };
    const pos3 = computeQuickSpawnPosition(
      [anchor, child1, child2],
      anchor,
      'downstream',
      'audio',
      measured,
    );
    assert.equal(pos3.x, pos1.x);
    assert.equal(pos3.y, pos2.y + 420 + 48);

    // 4. Unmeasured stage3d anchor uses 424px fallback width (never 280px)
    const stageAnchor = makeNode('s3d-1', 'stage3d', 100, 100);
    assert.equal(getDefaultNodeDimensions('stage3d').width, 424);
    const stageDown = computeQuickSpawnPosition([stageAnchor], stageAnchor, 'downstream', 'image', {});
    assert.deepEqual(stageDown, { x: 100 + 424 + 110, y: 100 });

    // 5. Upstream spawn accounts for targetType width (stage3d 424px vs text 280px) and avoids collisions
    const upStage = computeQuickSpawnPosition([anchor], anchor, 'upstream', 'stage3d', measured);
    assert.deepEqual(upStage, { x: 400 - 424 - 110, y: 240 });

    const textW = getDefaultNodeDimensions('text').width;
    const upObstacle = makeNode('up-1', 'text', 400 - textW - 110, 240);
    const upText = computeQuickSpawnPosition(
      [anchor, upObstacle],
      anchor,
      'upstream',
      'text',
      { ...measured, 'up-1': { width: textW, height: 160 } },
    );
    assert.equal(upText.x, 400 - textW - 110);
    assert.equal(upText.y, 240 + 160 + 48);

    // 6. Tall 9:16 target media node (~468px tall) above an existing lower node at y=620 avoids overlap
    const lowerNode = makeNode('low-1', 'image', pos1.x, 620);
    const tallTargetPos = computeQuickSpawnPosition(
      [anchor, lowerNode],
      anchor,
      'downstream',
      'image',
      { ...measured, 'low-1': { width: 236, height: 220 } },
      '9:16',
    );
    assert.equal(tallTargetPos.x, pos1.x);
    assert.equal(tallTargetPos.y, 620 + 220 + 48);
  });

  it('clamps QuickConnectMenu & SpawnPicker inside short/narrow viewports and flips horizontally near right/left edges', () => {
    // 1. Center downstream port -> opens cleanly right of port
    const normal = computeQuickConnectPosition({
      anchorScreenX: 400,
      anchorScreenY: 300,
      stageWidth: 1000,
      stageHeight: 760,
      direction: 'downstream',
      origin: 'port-click',
      menuWidth: 256,
      menuHeight: 280,
    });
    assert.equal(normal.flippedHorizontal, false);
    assert.equal(normal.left, 414);
    assert.equal(normal.top, 276);
    assert.equal(normal.maxHeight, 328);

    // 2. Downstream port near right edge -> flips cleanly to left of port without covering '+'
    const rightEdge = computeQuickConnectPosition({
      anchorScreenX: 940,
      anchorScreenY: 300,
      stageWidth: 974,
      stageHeight: 760,
      direction: 'downstream',
      origin: 'port-click',
      menuWidth: 256,
      menuHeight: 280,
    });
    assert.equal(rightEdge.flippedHorizontal, true);
    assert.equal(rightEdge.left, 940 - 14 - 256);
    assert.ok(rightEdge.left + 256 <= 940 - 14);

    // 3. Upstream port near left edge -> flips cleanly to right of port
    const leftEdge = computeQuickConnectPosition({
      anchorScreenX: 40,
      anchorScreenY: 300,
      stageWidth: 974,
      stageHeight: 760,
      direction: 'upstream',
      origin: 'port-click',
      menuWidth: 256,
      menuHeight: 240,
    });
    assert.equal(leftEdge.flippedHorizontal, true);
    assert.equal(leftEdge.left, 54);

    // 4. Short viewport (960x420 -> stageHeight=286): maxHeight shrinks so bottom NEVER clips
    const shortVp = computeQuickConnectPosition({
      anchorScreenX: 400,
      anchorScreenY: 220,
      stageWidth: 878,
      stageHeight: 286,
      direction: 'downstream',
      origin: 'port-click',
      menuWidth: 256,
      menuHeight: 282,
    });
    assert.equal(shortVp.maxHeight, 286 - 24);
    assert.equal(shortVp.top, 12);
    assert.ok(shortVp.top + shortVp.maxHeight <= 286 - 12);

    // 5. Short 2-item menu near lower half stays anchored beside port (does not jump 200px up)
    const shortMenu = computeQuickConnectPosition({
      anchorScreenX: 400,
      anchorScreenY: 560,
      stageWidth: 1000,
      stageHeight: 762,
      direction: 'downstream',
      origin: 'port-click',
      menuWidth: 256,
      menuHeight: 139,
    });
    assert.equal(shortMenu.top, 536);

    // 6. Narrow stage clamps maxWidth inside margins
    const narrow = computeQuickConnectPosition({
      anchorScreenX: 160,
      anchorScreenY: 200,
      stageWidth: 220,
      stageHeight: 500,
      direction: 'downstream',
      origin: 'port-click',
      menuWidth: 256,
      menuHeight: 240,
    });
    assert.equal(narrow.maxWidth, 220 - 24);
    assert.equal(narrow.left, 12);

    // 7. SpawnPicker clamps right/bottom and shrinks maxHeight on short viewports
    const pickerShort = computeSpawnPickerPosition({
      anchorScreenX: 850,
      anchorScreenY: 260,
      stageWidth: 878,
      stageHeight: 286,
      menuWidth: 220,
      menuHeight: 340,
    });
    assert.equal(pickerShort.maxHeight, 286 - 24);
    assert.equal(pickerShort.top, 12);
    assert.equal(pickerShort.left, 878 - 12 - 220);
  });

  it('includes valid text and stage3d quick-spawn options in frequency order while keeping all options port-compatible', () => {
    const scriptDown = getQuickSpawnOptions('script', 'downstream');
    assert.deepEqual(
      scriptDown.map((o) => o.nodeType),
      ['image', 'video', 'script', 'director', 'audio', 'text', 'stage3d'],
    );
    const directorDown = getQuickSpawnOptions('director', 'downstream');
    assert.deepEqual(
      directorDown.map((o) => o.nodeType),
      ['image', 'video', 'script', 'audio', 'text', 'stage3d'],
    );
    const imageDown = getQuickSpawnOptions('image', 'downstream');
    assert.equal(imageDown[imageDown.length - 1]?.nodeType, 'stage3d');
    assert.equal(imageDown[imageDown.length - 1]?.targetHandle, 'ref_image');

    for (const anchorType of ['text', 'script', 'director', 'image', 'video', 'audio', 'editor', 'stage3d'] as NodeType[]) {
      for (const opt of getQuickSpawnOptions(anchorType, 'downstream')) {
        const check = canConnectPorts(anchorType, opt.sourceHandle, opt.nodeType, opt.targetHandle, opt.mode);
        assert.equal(check.valid, true, `${anchorType} -> ${opt.id} should be valid`);
      }
    }
  });

  it('selects provider-safe models across every quick-spawn mode for signed-in OpenDesign and AtlasCloud accounts', () => {
    const odModels: ModelDescriptor[] = [
      {
        id: 'opendesign:nano-banana-3',
        name: 'Nano Banana 3',
        displayName: 'Nano Banana 3',
        providerId: 'opendesign-account',
        providerKind: 'opendesign-account',
        modality: 'image',
        costTier: 'standard',
        categories: ['TEXT-TO-IMAGE'],
        supportedModes: ['text-to-image', 'image-to-image'],
        supportsReferenceImages: true,
        isDefault: true,
      },
      {
        id: 'opendesign:happywan',
        name: 'HappyWan',
        displayName: 'HappyWan',
        providerId: 'opendesign-account',
        providerKind: 'opendesign-account',
        modality: 'video',
        costTier: 'standard',
        categories: ['IMAGE-TO-VIDEO', 'TEXT-TO-VIDEO'],
        supportedModes: ['text-to-video', 'image-to-video', 'first-last-frame-to-video', 'video-to-video', 'reference-to-video'],
        supportsReferenceImages: true,
        supportsFirstLastFrame: true,
      },
      {
        id: 'opendesign:magi-2',
        name: 'Magi 2',
        displayName: 'Magi 2',
        providerId: 'opendesign-account',
        providerKind: 'opendesign-account',
        modality: 'video',
        costTier: 'standard',
        categories: ['IMAGE-TO-VIDEO', 'TEXT-TO-VIDEO'],
        supportedModes: ['text-to-video', 'image-to-video'],
        supportsReferenceImages: true,
      },
      {
        id: 'opendesign:elevenlabs-tts',
        name: 'ElevenLabs TTS',
        displayName: 'ElevenLabs TTS',
        providerId: 'opendesign-account',
        providerKind: 'opendesign-account',
        modality: 'audio',
        costTier: 'standard',
        categories: ['TEXT-TO-SPEECH'],
        supportedModes: ['text-to-speech'],
      },
      {
        id: 'opendesign:minimax-music',
        name: 'MiniMax Music',
        displayName: 'MiniMax Music',
        providerId: 'opendesign-account',
        providerKind: 'opendesign-account',
        modality: 'audio',
        costTier: 'standard',
        categories: ['TEXT-TO-MUSIC'],
        supportedModes: ['text-to-music'],
      },
      {
        id: 'opendesign:elevenlabs-sfx',
        name: 'ElevenLabs SFX',
        displayName: 'ElevenLabs SFX',
        providerId: 'opendesign-account',
        providerKind: 'opendesign-account',
        modality: 'audio',
        costTier: 'standard',
        categories: ['TEXT-TO-SFX'],
        supportedModes: ['text-to-sound-effects'],
      },
    ];

    const combinedCatalog = [...odModels, ...CURATED_MODELS];
    const noAtlasKeyProviders: ProviderConfig[] = [
      { id: 'atlascloud', kind: 'atlascloud', name: 'AtlasCloud', enabled: true, hasApiKey: false },
    ];
    const atlasKeyProviders: ProviderConfig[] = [
      { id: 'atlascloud', kind: 'atlascloud', name: 'AtlasCloud', enabled: true, hasApiKey: true },
    ];

    // Signed-in OpenDesign without AtlasCloud key MUST stay inside OpenDesign scope for supported modes
    const odModes: Array<['image' | 'video' | 'audio', string, string]> = [
      ['image', 'text-to-image', 'opendesign:nano-banana-3'],
      ['image', 'image-to-image', 'opendesign:nano-banana-3'],
      ['video', 'text-to-video', 'opendesign:happywan'],
      ['video', 'image-to-video', 'opendesign:happywan'],
      ['video', 'first-last-frame', 'opendesign:happywan'],
      ['video', 'reference-to-video', 'opendesign:happywan'],
      ['audio', 'text-to-speech', 'opendesign:elevenlabs-tts'],
      ['audio', 'text-to-music', 'opendesign:minimax-music'],
      ['audio', 'text-to-sfx', 'opendesign:elevenlabs-sfx'],
    ];

    for (const [modality, mode, expectedId] of odModes) {
      const picked = selectMediaModel(
        combinedCatalog,
        noAtlasKeyProviders,
        true,
        modality,
        undefined,
        mode,
      );
      assert.ok(picked, `Expected OpenDesign model for ${modality}/${mode}`);
      assert.equal(picked.providerKind, 'opendesign-account', `Must stay in OpenDesign scope for ${modality}/${mode}`);
      assert.equal(picked.id, expectedId, `Expected ${expectedId} for ${modality}/${mode}`);
    }

    // Specialized modes (lipsync/video-extend/upscale) with NO matching OpenDesign model preserve
    // their specialized curated preset (providerId: 'atlascloud', never falsely bound to a general
    // opendesign model) so #97's missingAccountRequirement cleanly reports 'specialized'.
    const catalogWithoutHappywan = [
      ...odModels.filter((m) => m.id !== 'opendesign:happywan'),
      ...CURATED_MODELS,
    ];
    const unmatchedSpecialized: Array<['image' | 'video', string, string]> = [
      ['image', 'upscale', 'atlascloud/image-upscaler'],
      ['video', 'lipsync', 'veed/lipsync'],
      ['video', 'video-extend', 'alibaba/happywan/video-extend'],
      ['video', 'upscale', 'atlascloud/video-upscaler'],
    ];
    for (const [modality, mode, expectedId] of unmatchedSpecialized) {
      const picked = selectMediaModel(
        catalogWithoutHappywan,
        noAtlasKeyProviders,
        true,
        modality,
        undefined,
        mode,
      );
      assert.ok(picked, `Expected specialized preset for ${modality}/${mode}`);
      assert.equal(picked.id, expectedId);
      assert.equal(picked.providerId, 'atlascloud');
      assert.equal(
        missingAccountRequirement(
          modality,
          { mode, model: picked.id, providerId: picked.providerId },
          catalogWithoutHappywan,
          noAtlasKeyProviders,
        ),
        'specialized',
      );
    }

    // AtlasCloud / signed-out picks mode-compatible curated models and honors user defaults for generic modes
    const preferredImg = 'bytedance/seedream-v5.0-flash/text-to-image';
    const t2iWithPref = selectMediaModel(
      CURATED_MODELS,
      atlasKeyProviders,
      false,
      'image',
      preferredImg,
      'text-to-image',
    );
    assert.equal(t2iWithPref?.id, preferredImg);

    const i2iWithT2iPref = selectMediaModel(
      CURATED_MODELS,
      atlasKeyProviders,
      false,
      'image',
      preferredImg,
      'image-to-image',
    );
    assert.equal(i2iWithT2iPref?.id, 'google/nano-banana-3/edit');

    assert.equal(
      selectMediaModel(CURATED_MODELS, atlasKeyProviders, false, 'video', undefined, 'text-to-video')?.id,
      'minimax/h3-developer/text-to-video',
    );
    assert.equal(
      selectMediaModel(CURATED_MODELS, atlasKeyProviders, false, 'video', undefined, 'lipsync')?.id,
      'veed/lipsync',
    );
    assert.equal(
      selectMediaModel(CURATED_MODELS, atlasKeyProviders, false, 'video', undefined, 'video-extend')?.id,
      'alibaba/happywan/video-extend',
    );
    assert.equal(
      selectMediaModel(CURATED_MODELS, atlasKeyProviders, false, 'video', undefined, 'reference-to-video')?.id,
      'minimax/h3-fast/reference-to-video',
    );
    assert.equal(
      selectMediaModel(CURATED_MODELS, atlasKeyProviders, false, 'image', undefined, 'upscale')?.id,
      'atlascloud/image-upscaler',
    );
    assert.equal(
      selectMediaModel(CURATED_MODELS, atlasKeyProviders, false, 'video', undefined, 'upscale')?.id,
      'atlascloud/video-upscaler',
    );
    assert.equal(
      selectMediaModel(CURATED_MODELS, atlasKeyProviders, false, 'audio', undefined, 'text-to-sfx')?.id,
      'elevenlabs/sfx-v3/text-to-sound-effects',
    );
    assert.equal(
      modelMatchesMediaMode(odModels[1], 'video', 'first-last-frame'),
      true,
    );
    assert.equal(
      modelMatchesMediaMode(odModels[5], 'audio', 'text-to-sfx'),
      true,
    );

    // 7. OpenDesign underscore capability tokens (VIDEO_UPSCALE / LIP_SYNC) match normalized modes
    const odUpscaler: ModelDescriptor = {
      id: 'opendesign:video-upscaler',
      name: 'OD Video Upscaler',
      displayName: 'OD Video Upscaler',
      providerId: 'opendesign-account',
      providerKind: 'opendesign-account',
      modality: 'video',
      costTier: 'standard',
      categories: ['VIDEO_UPSCALE'],
    };
    assert.equal(modelMatchesMediaMode(odUpscaler, 'video', 'upscale'), true);
    assert.equal(
      selectMediaModel([odModels[1], odUpscaler], noAtlasKeyProviders, true, 'video', undefined, 'upscale')?.id,
      'opendesign:video-upscaler',
    );

    // 8. OpenDesign-only pool (AtlasCloud disabled) NEVER falls back to a plain model on specialized modes
    assert.equal(
      selectMediaModel([odModels[1]], noAtlasKeyProviders, true, 'video', 'opendesign:happywan', 'lipsync'),
      undefined,
    );

    // 9. Signed-in OpenDesign user without AtlasCloud key and empty odModels MUST NOT fall back to keyless AtlasCloud
    assert.equal(
      selectMediaModel(CURATED_MODELS, noAtlasKeyProviders, true, 'image', undefined, 'text-to-image'),
      undefined,
    );
    // ...unless another credentialed provider (e.g. keyed fal) is enabled
    const falModel: ModelDescriptor = {
      id: 'fal:flux-dev',
      name: 'Flux Dev',
      displayName: 'Flux Dev',
      providerId: 'fal',
      providerKind: 'fal',
      modality: 'image',
      costTier: 'standard',
      categories: ['TEXT-TO-IMAGE'],
      supportedModes: ['text-to-image'],
    };
    assert.equal(
      selectMediaModel(
        [...CURATED_MODELS, falModel],
        [
          ...noAtlasKeyProviders,
          { id: 'fal', kind: 'fal', name: 'fal', enabled: true, hasApiKey: true },
        ],
        true,
        'image',
        undefined,
        'text-to-image',
      )?.id,
      'fal:flux-dev',
    );
  });
});

describe('OPEND-7072 Headless Chrome E2E', () => {
  const tempDirs: string[] = [];

  async function makeTempDir(prefix: string): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  after(async () => {
    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('verifies click-to-spawn across all 8 node types, zero-overlap siblings, toggle, drag-connect, right-edge flip, short-viewport clamping & spawnPicker Esc', async (t) => {
    const indexPath = path.join(WEB_DIST_DIR, 'index.html');
    const chromePath = resolveChromePath();
    if (!existsSync(indexPath) || !chromePath) {
      t.skip('Requires built web/dist and local Chrome binary');
      return;
    }

    const tmpRoot = await makeTempDir('opentv-7072-e2e-');
    const handle = await createServer({
      port: 0,
      host: '127.0.0.1',
      projectsDir: path.join(tmpRoot, 'projects'),
      configPath: path.join(tmpRoot, 'config.json'),
      templatesPath: path.join(tmpRoot, 'templates.json'),
      webDistDir: WEB_DIST_DIR,
      enableWatcher: false,
      tracking: { spmA: null },
    });

    const { store } = handle;
    const { project, canvas: allNodesCanvas } = await store.createProject({ name: 'OPEND-7072 E2E' });

    const allTypes: NodeType[] = ['text', 'script', 'director', 'image', 'video', 'audio', 'editor', 'stage3d'];
    for (let i = 0; i < allTypes.length; i += 1) {
      const nodeType = allTypes[i];
      await store.addNode(project.id, allNodesCanvas.id, {
        id: `n-${nodeType}`,
        type: nodeType,
        position: { x: 100 + (i % 4) * 520, y: 100 + Math.floor(i / 4) * 480 },
        data: { label: `Node ${nodeType}` },
      });
    }

    const soloCanvas = await store.createCanvas(project.id, { name: '画布 2' });
    await store.addNode(project.id, soloCanvas.id, {
      id: 'n-solo-text',
      type: 'text',
      position: { x: 400, y: 240 },
      data: { label: '文本节点', prompt: 'cyberpunk rainy neon alley' },
    });

    const { url } = await handle.listen(0, '127.0.0.1');
    const browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];

    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 1440, height: 900 });
      page.on('pageerror', (err) => pageErrors.push(err instanceof Error ? err.message : String(err)));
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          const text = msg.text();
          // Headless CI containers without GPU/WebGL may log Three.js WebGL context init failure on Stage3DNode
          if (text.includes('THREE.WebGLRenderer')) return;
          consoleErrors.push(text);
        }
      });

      // 1. All 8 node types open QuickConnectMenu with valid options & polished zh tooltip
      await page.goto(`${url}/projects/${project.id}/canvas/${allNodesCanvas.id}`, {
        waitUntil: 'domcontentloaded',
      });
      await page.waitForSelector('.react-flow__node[data-id="n-stage3d"]', { timeout: 10000 });
      await new Promise((r) => setTimeout(r, 600));

      for (const nodeType of allTypes) {
        const hInfo = await page.evaluate((nid) => {
          const el = document.querySelector(`.react-flow__node[data-id="${nid}"] .otv-handle-right`) as HTMLElement | null;
          return el ? { rect: el.getBoundingClientRect().toJSON(), title: el.getAttribute('title') } : null;
        }, `n-${nodeType}`);
        assert.ok(hInfo, `Right '+' handle should exist on ${nodeType}`);
        assert.ok(hInfo.title?.includes('点击添加下游节点'), `Polished zh tooltip expected on ${nodeType}`);

        await page.mouse.click(hInfo.rect.x + hInfo.rect.width / 2, hInfo.rect.y + hInfo.rect.height / 2);
        await new Promise((r) => setTimeout(r, 150));

        const menuState = await page.evaluate(() => {
          const menu = document.querySelector('[data-testid="quick-connect-menu"]') as HTMLElement | null;
          const stage = document.querySelector('.otv-flow-wrap')!.getBoundingClientRect();
          const mRect = menu?.getBoundingClientRect();
          const labels = Array.from(menu?.querySelectorAll('.otv-quick-connect-label') ?? []).map(
            (e) => e.textContent?.trim() ?? '',
          );
          return {
            open: Boolean(menu),
            labels,
            insideStage: Boolean(
              mRect &&
                mRect.left >= stage.left - 1 &&
                mRect.top >= stage.top - 1 &&
                mRect.right <= stage.right + 1 &&
                mRect.bottom <= stage.bottom + 1,
            ),
          };
        });
        assert.equal(menuState.open, true, `QuickConnectMenu should open on ${nodeType}`);
        assert.ok(menuState.labels.length > 0, `Options expected for ${nodeType}`);
        assert.equal(menuState.insideStage, true, `Menu must stay inside stage for ${nodeType}`);
        if (nodeType === 'script' || nodeType === 'text') {
          assert.ok(menuState.labels.includes('文本节点'), `${nodeType} should offer 文本节点`);
          assert.ok(menuState.labels.includes('3D 虚拟片场'), `${nodeType} should offer 3D 虚拟片场`);
        }
        if (nodeType === 'image') {
          assert.ok(menuState.labels.includes('3D 虚拟片场'), 'image should offer 3D 虚拟片场');
        }

        await page.keyboard.press('Escape');
        await new Promise((r) => setTimeout(r, 100));
      }

      // 2. Solo text canvas: toggle same handle, Escape/outside cancel, sequential zero-overlap creation & persistence
      const soloUrl = `${url}/projects/${project.id}/canvas/${soloCanvas.id}`;
      await page.goto(soloUrl, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.react-flow__node[data-id="n-solo-text"]', { timeout: 10000 });
      await new Promise((r) => setTimeout(r, 500));

      const getSoloHandle = () =>
        page.evaluate(() => {
          const el = document.querySelector('.react-flow__node[data-id="n-solo-text"] .otv-handle-right') as HTMLElement;
          return el.getBoundingClientRect().toJSON();
        });

      const h1 = await getSoloHandle();
      // Click once -> open
      await page.mouse.click(h1.x + h1.width / 2, h1.y + h1.height / 2);
      await new Promise((r) => setTimeout(r, 160));
      assert.equal(
        await page.evaluate(() => Boolean(document.querySelector('[data-testid="quick-connect-menu"]'))),
        true,
      );

      // Click SAME '+' handle again -> toggles closed with 0 nodes created
      await page.mouse.click(h1.x + h1.width / 2, h1.y + h1.height / 2);
      await new Promise((r) => setTimeout(r, 160));
      assert.deepEqual(
        await page.evaluate(() => ({
          open: Boolean(document.querySelector('[data-testid="quick-connect-menu"]')),
          nodes: document.querySelectorAll('.react-flow__node').length,
          edges: document.querySelectorAll('.react-flow__edge').length,
        })),
        { open: false, nodes: 1, edges: 0 },
      );

      // Re-open, navigate with ArrowDown (moves DOM focus in sync) + Enter to create 1st downstream node ('文生视频')
      await page.mouse.click(h1.x + h1.width / 2, h1.y + h1.height / 2);
      await new Promise((r) => setTimeout(r, 160));
      await page.keyboard.press('ArrowDown');
      const focusAfterArrow = await page.evaluate(() => {
        const items = Array.from(document.querySelectorAll('[data-testid="quick-connect-menu"] [role="menuitem"]'));
        return items.indexOf(document.activeElement as Element);
      });
      assert.equal(focusAfterArrow, 1, 'ArrowDown must move DOM focus to the second menuitem');

      // Focusing an external editable textarea while menu is open must NOT let ArrowDown/Enter hijack typing
      await page.evaluate(() => {
        const ta = document.createElement('textarea');
        ta.id = 'test-external-ta';
        document.body.appendChild(ta);
        ta.focus();
      });
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      const externalTaCheck = await page.evaluate(() => {
        const ta = document.getElementById('test-external-ta') as HTMLTextAreaElement | null;
        const val = ta?.value ?? '';
        ta?.remove();
        return {
          val,
          open: Boolean(document.querySelector('[data-testid="quick-connect-menu"]')),
          nodes: document.querySelectorAll('.react-flow__node').length,
        };
      });
      assert.equal(externalTaCheck.val, '\n', 'Enter inside external textarea must insert newline');
      assert.equal(externalTaCheck.open, true, 'Menu must not spawn from external textarea Enter');
      assert.equal(externalTaCheck.nodes, 1);

      // Move focus back into menu item 1 and confirm Enter creates the highlighted item
      await page.evaluate(() => {
        const items = document.querySelectorAll<HTMLButtonElement>('[data-testid="quick-connect-menu"] [role="menuitem"]');
        items[1]?.focus();
      });
      await page.keyboard.press('Enter');
      await new Promise((r) => setTimeout(r, 260));

      const afterFirst = await page.evaluate(() => {
        const nodes = Array.from(document.querySelectorAll('.react-flow__node')).map((el) => ({
          id: el.getAttribute('data-id'),
          selected: el.classList.contains('selected'),
          rect: el.getBoundingClientRect().toJSON(),
        }));
        return {
          open: Boolean(document.querySelector('[data-testid="quick-connect-menu"]')),
          nodes,
          edges: document.querySelectorAll('.react-flow__edge').length,
        };
      });
      assert.equal(afterFirst.open, false);
      assert.equal(afterFirst.nodes.length, 2);
      assert.equal(afterFirst.edges, 1);
      assert.equal(afterFirst.nodes[1].selected, true, 'Newly created downstream node must be selected');
      assert.ok(afterFirst.nodes[1].rect.left > afterFirst.nodes[0].rect.right, 'Downstream node must be placed to the right');

      // Click original text node '+' a 2nd time -> create 2nd downstream sibling ('文生图') -> ZERO OVERLAP
      const h2 = await getSoloHandle();
      await page.mouse.click(h2.x + h2.width / 2, h2.y + h2.height / 2);
      await new Promise((r) => setTimeout(r, 180));
      await page.click('[data-testid="quick-connect-menu"] .otv-quick-connect-item:first-child');
      await new Promise((r) => setTimeout(r, 280));

      const afterSecond = await page.evaluate(() => {
        const nodes = Array.from(document.querySelectorAll('.react-flow__node')).map((el) => ({
          id: el.getAttribute('data-id'),
          rect: el.getBoundingClientRect().toJSON(),
        }));
        return { nodes, edges: document.querySelectorAll('.react-flow__edge').length };
      });
      assert.equal(afterSecond.nodes.length, 3);
      assert.equal(afterSecond.edges, 2);
      const sib1 = afterSecond.nodes[1].rect;
      const sib2 = afterSecond.nodes[2].rect;
      const overlapY = Math.max(0, Math.min(sib1.bottom, sib2.bottom) - Math.max(sib1.top, sib2.top));
      assert.equal(overlapY, 0, `2nd sibling must NOT overlap 1st sibling (got overlapY=${overlapY})`);

      // Wait for debounced save and verify persistence on disk
      await new Promise((r) => setTimeout(r, 700));
      const persisted = await store.getCanvas(project.id, soloCanvas.id);
      assert.equal(persisted.nodes.length, 3);
      assert.equal(persisted.edges.length, 2);
      assert.ok(persisted.edges.every((e) => e.source === 'n-solo-text' && e.sourceHandle === 'out_text' && e.targetHandle === 'prompt'));

      // 3. Drag-connect to existing node -> connects WITHOUT opening QuickConnectMenu or creating a node
      await store.addNode(project.id, soloCanvas.id, {
        id: 'n-target-script',
        type: 'script',
        position: { x: 960, y: 80 },
        data: { label: 'Target Script' },
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.react-flow__node[data-id="n-target-script"]', { timeout: 10000 });
      await new Promise((r) => setTimeout(r, 500));

      const dragBoxes = await page.evaluate(() => {
        const src = document.querySelector('.react-flow__node[data-id="n-solo-text"] .otv-handle-right') as HTMLElement;
        const tgt = document.querySelector('.react-flow__node[data-id="n-target-script"] .otv-handle-left') as HTMLElement;
        return { src: src.getBoundingClientRect().toJSON(), tgt: tgt.getBoundingClientRect().toJSON() };
      });
      await page.mouse.move(dragBoxes.src.x + dragBoxes.src.width / 2, dragBoxes.src.y + dragBoxes.src.height / 2);
      await page.mouse.down();
      await page.mouse.move(dragBoxes.tgt.x + dragBoxes.tgt.width / 2, dragBoxes.tgt.y + dragBoxes.tgt.height / 2, { steps: 12 });
      await page.mouse.up();
      await new Promise((r) => setTimeout(r, 250));
      assert.deepEqual(
        await page.evaluate(() => ({
          open: Boolean(document.querySelector('[data-testid="quick-connect-menu"]')),
          nodes: document.querySelectorAll('.react-flow__node').length,
          edges: document.querySelectorAll('.react-flow__edge').length,
        })),
        { open: false, nodes: 4, edges: 3 },
      );

      // 4. Double-click blank canvas opens spawnPicker AND Escape closes it cleanly
      const blankCorner = await page.evaluate(() => {
        const stage = document.querySelector('.otv-flow-wrap')!.getBoundingClientRect();
        return { x: stage.right - 20, y: stage.bottom - 20 };
      });
      await page.mouse.click(blankCorner.x, blankCorner.y, { count: 2 });
      await new Promise((r) => setTimeout(r, 200));
      const pickerCheck = await page.evaluate(() => {
        const picker = document.querySelector('[data-testid="canvas-spawn-picker"]') as HTMLElement | null;
        const stage = document.querySelector('.otv-flow-wrap')!.getBoundingClientRect();
        const pRect = picker?.getBoundingClientRect();
        return {
          open: Boolean(picker),
          insideStage: Boolean(
            pRect &&
              pRect.left >= stage.left - 1 &&
              pRect.top >= stage.top - 1 &&
              pRect.right <= stage.right + 1 &&
              pRect.bottom <= stage.bottom + 1,
          ),
        };
      });
      assert.equal(pickerCheck.open, true);
      assert.equal(pickerCheck.insideStage, true, 'spawnPicker near bottom-right corner must stay inside stage');

      await page.keyboard.press('Escape');
      await new Promise((r) => setTimeout(r, 140));
      assert.equal(
        await page.evaluate(() => Boolean(document.querySelector('[data-testid="canvas-spawn-picker"]'))),
        false,
        'Escape must dismiss double-click spawnPicker',
      );

      // 5. Right-edge flip: place handle near right edge by panning viewport right -> menu flips left of '+' without covering it
      const rightEdgeCanvas = await store.createCanvas(project.id, { name: 'Edge Canvas' });
      await store.addNode(project.id, rightEdgeCanvas.id, {
        id: 'n-edge-text',
        type: 'text',
        position: { x: 400, y: 240 },
        data: { label: 'Edge Text' },
      });
      await page.goto(`${url}/projects/${project.id}/canvas/${rightEdgeCanvas.id}`, {
        waitUntil: 'domcontentloaded',
      });
      await page.waitForSelector('.react-flow__node[data-id="n-edge-text"]', { timeout: 10000 });
      await new Promise((r) => setTimeout(r, 500));

      // Pan the node toward the right edge of the canvas stage using pan mode (H)
      await page.keyboard.press('h');
      const panStart = await page.evaluate(() => {
        const stage = document.querySelector('.otv-flow-wrap')!.getBoundingClientRect();
        const handle = document.querySelector('.react-flow__node[data-id="n-edge-text"] .otv-handle-right')!.getBoundingClientRect();
        const deltaNeeded = stage.right - 36 - (handle.x + handle.width / 2);
        return { startX: stage.left + 80, startY: stage.top + 80, deltaNeeded };
      });
      await page.mouse.move(panStart.startX, panStart.startY);
      await page.mouse.down();
      await page.mouse.move(panStart.startX + panStart.deltaNeeded, panStart.startY, { steps: 10 });
      await page.mouse.up();
      await page.keyboard.press('v');
      await new Promise((r) => setTimeout(r, 200));

      const edgeHandle = await page.evaluate(() => {
        const el = document.querySelector('.react-flow__node[data-id="n-edge-text"] .otv-handle-right') as HTMLElement;
        return el.getBoundingClientRect().toJSON();
      });
      await page.mouse.click(edgeHandle.x + edgeHandle.width / 2, edgeHandle.y + edgeHandle.height / 2);
      await new Promise((r) => setTimeout(r, 200));
      const rightEdgeMenu = await page.evaluate(() => {
        const menu = document.querySelector('[data-testid="quick-connect-menu"]') as HTMLElement | null;
        const stage = document.querySelector('.otv-flow-wrap')!.getBoundingClientRect();
        const handle = document.querySelector('.react-flow__node[data-id="n-edge-text"] .otv-handle-right')!.getBoundingClientRect();
        const mRect = menu?.getBoundingClientRect();
        return {
          open: Boolean(menu),
          flippedX: menu?.getAttribute('data-flipped-x') === 'true',
          rightInside: Boolean(mRect && mRect.right <= stage.right + 1),
          doesNotCoverHandle: Boolean(mRect && mRect.right <= handle.left + 4),
        };
      });
      assert.equal(rightEdgeMenu.open, true);
      assert.equal(rightEdgeMenu.flippedX, true, 'Menu near right edge must flip horizontally');
      assert.equal(rightEdgeMenu.rightInside, true, 'Menu near right edge must stay inside stage');
      assert.equal(rightEdgeMenu.doesNotCoverHandle, true, 'Flipped menu must not cover the + handle');

      // 6. Wheel pan/zoom while QuickConnectMenu is open dismisses it (no stale floating menu)
      const stageMid = await page.evaluate(() => {
        const s = document.querySelector('.otv-flow-wrap')!.getBoundingClientRect();
        return { x: s.left + 80, y: s.top + 80 };
      });
      await page.mouse.move(stageMid.x, stageMid.y);
      await page.mouse.wheel({ deltaX: 0, deltaY: 100 });
      await new Promise((r) => setTimeout(r, 180));
      assert.equal(
        await page.evaluate(() => Boolean(document.querySelector('[data-testid="quick-connect-menu"]'))),
        false,
        'Wheel zoom/pan must dismiss QuickConnectMenu instead of leaving it floating detached',
      );

      // 7. Short viewport (960x420): collapse floating Agent overlay so canvas is unobstructed,
      // then verify QuickConnectMenu shrinks maxHeight and NEVER clips bottom
      await page.setViewport({ width: 960, height: 420 });
      await page.goto(`${url}/projects/${project.id}/canvas/${rightEdgeCanvas.id}`, {
        waitUntil: 'domcontentloaded',
      });
      await page.waitForSelector('.react-flow__node[data-id="n-edge-text"]', { timeout: 10000 });
      await new Promise((r) => setTimeout(r, 500));
      const collapseBtn = await page.$('button[title="收起面板"], button[title="Collapse"]');
      if (collapseBtn) {
        await collapseBtn.click();
        await new Promise((r) => setTimeout(r, 200));
      }

      const shortHandle = await page.evaluate(() => {
        const el = document.querySelector('.react-flow__node[data-id="n-edge-text"] .otv-handle-right') as HTMLElement;
        return el.getBoundingClientRect().toJSON();
      });
      await page.mouse.click(shortHandle.x + shortHandle.width / 2, shortHandle.y + shortHandle.height / 2);
      await new Promise((r) => setTimeout(r, 200));
      const shortMenuCheck = await page.evaluate(() => {
        const menu = document.querySelector('[data-testid="quick-connect-menu"]') as HTMLElement | null;
        const stage = document.querySelector('.otv-flow-wrap')!.getBoundingClientRect();
        const mRect = menu?.getBoundingClientRect();
        return {
          open: Boolean(menu),
          stageH: Math.round(stage.height),
          menuH: mRect ? Math.round(mRect.height) : 0,
          clippedBottom: Boolean(mRect && mRect.bottom > stage.bottom + 1),
          clippedTop: Boolean(mRect && mRect.top < stage.top - 1),
          clippedRight: Boolean(mRect && mRect.right > stage.right + 1),
        };
      });
      assert.equal(shortMenuCheck.open, true);
      assert.equal(shortMenuCheck.clippedBottom, false, 'Short viewport menu must NEVER clip bottom');
      assert.equal(shortMenuCheck.clippedTop, false);
      assert.equal(shortMenuCheck.clippedRight, false);
      assert.ok(shortMenuCheck.menuH <= shortMenuCheck.stageH - 20);

      // 8. Zoomed canvas (zoom out via Cmd/Ctrl+- and click '+') + English locale labels
      await page.setViewport({ width: 1440, height: 900 });
      await page.evaluate(() => {
        localStorage.setItem('opentv.locale', 'en-US');
      });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.react-flow__node[data-id="n-edge-text"]', { timeout: 10000 });
      await new Promise((r) => setTimeout(r, 500));

      // Zoom out twice via Cmd/Ctrl+- and verify QuickConnectMenu opens cleanly in English
      await page.keyboard.down('Meta');
      await page.keyboard.press('-');
      await page.keyboard.press('-');
      await page.keyboard.up('Meta');
      await new Promise((r) => setTimeout(r, 300));

      const zoomedHandle = await page.evaluate(() => {
        const el = document.querySelector('.react-flow__node[data-id="n-edge-text"] .otv-handle-right') as HTMLElement;
        return el.getBoundingClientRect().toJSON();
      });
      await page.mouse.click(zoomedHandle.x + zoomedHandle.width / 2, zoomedHandle.y + zoomedHandle.height / 2);
      await new Promise((r) => setTimeout(r, 200));
      const enZoomedMenu = await page.evaluate(() => {
        const menu = document.querySelector('[data-testid="quick-connect-menu"]') as HTMLElement | null;
        const stage = document.querySelector('.otv-flow-wrap')!.getBoundingClientRect();
        const mRect = menu?.getBoundingClientRect();
        const title = menu?.querySelector('.otv-quick-connect-title-text')?.textContent?.trim() ?? '';
        const labels = Array.from(menu?.querySelectorAll('.otv-quick-connect-label') ?? []).map(
          (e) => e.textContent?.trim() ?? '',
        );
        return {
          open: Boolean(menu),
          title,
          labels,
          insideStage: Boolean(
            mRect &&
              mRect.left >= stage.left - 1 &&
              mRect.top >= stage.top - 1 &&
              mRect.right <= stage.right + 1 &&
              mRect.bottom <= stage.bottom + 1,
          ),
        };
      });
      assert.equal(enZoomedMenu.open, true);
      assert.equal(enZoomedMenu.insideStage, true);
      assert.ok(enZoomedMenu.title.startsWith('Continue from '), `Expected EN title, got: ${enZoomedMenu.title}`);
      assert.ok(enZoomedMenu.labels.includes('Text Node'));
      assert.ok(enZoomedMenu.labels.includes('3D Director Stage'));

      // 9. Caller-level 9:16 tall-target collision test: spawning a 9:16 image node above an
      // existing node at y=620 in the target column must dodge the lower node cleanly.
      const tallCollisionCanvas = await store.createCanvas(project.id, { name: 'Tall Target Canvas' });
      await store.addNode(project.id, tallCollisionCanvas.id, {
        id: 'n-tall-anchor',
        type: 'text',
        position: { x: 100, y: 240 },
        data: { label: 'Anchor' },
      });
      await store.addNode(project.id, tallCollisionCanvas.id, {
        id: 'n-tall-lower',
        type: 'text',
        position: { x: 500, y: 620 },
        data: { label: 'Lower Obstacle' },
      });
      await page.goto(`${url}/projects/${project.id}/canvas/${tallCollisionCanvas.id}`, {
        waitUntil: 'domcontentloaded',
      });
      await page.waitForSelector('.react-flow__node[data-id="n-tall-lower"]', { timeout: 10000 });
      await new Promise((r) => setTimeout(r, 500));
      const tallHandle = await page.evaluate(() => {
        const el = document.querySelector('.react-flow__node[data-id="n-tall-anchor"] .otv-handle-right') as HTMLElement;
        return el.getBoundingClientRect().toJSON();
      });
      await page.mouse.click(tallHandle.x + tallHandle.width / 2, tallHandle.y + tallHandle.height / 2);
      await new Promise((r) => setTimeout(r, 180));
      await page.click('[data-testid="quick-connect-menu"] .otv-quick-connect-item:first-child');
      await new Promise((r) => setTimeout(r, 320));
      const tallOverlap = await page.evaluate(() => {
        const lower = document.querySelector('.react-flow__node[data-id="n-tall-lower"]')!.getBoundingClientRect();
        const spawned = Array.from(document.querySelectorAll('.react-flow__node')).find(
          (el) => !['n-tall-anchor', 'n-tall-lower'].includes(el.getAttribute('data-id') ?? ''),
        );
        const sRect = spawned?.getBoundingClientRect();
        if (!sRect) return { found: false, overlapY: -1 };
        const overlapY = Math.max(0, Math.min(lower.bottom, sRect.bottom) - Math.max(lower.top, sRect.top));
        return { found: true, overlapY };
      });
      assert.equal(tallOverlap.found, true);
      assert.equal(tallOverlap.overlapY, 0, `Tall 9:16 spawned node must not overlap lower node (overlapY=${tallOverlap.overlapY})`);

      assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `Unexpected console errors: ${consoleErrors.join('; ')}`);
    } finally {
      await browser.close();
      await handle.close();
    }
  });
});
