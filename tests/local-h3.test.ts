import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { LocalH3DoctorReport, ProviderConfig } from '../shared/types.ts';
import {
  clearLocalH3DoctorCache,
  detectLocalVideoEngine,
  generateLocalVideo,
  getLocalH3LaunchStatus,
  launchLocalH3StartScript,
  stopLocalH3,
  listLocalVideoModels,
  runLocalH3Doctor,
  testLocalVideoConnection,
} from '../server/providers/local-video.ts';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const SYNTHETIC_MP4 = Buffer.from([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, // ....ftyp
  0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00, // isom....
  0x69, 0x73, 0x6f, 0x6d, 0x6d, 0x70, 0x34, 0x31, // isommp41
]);

const SYNTHETIC_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

describe('Local MiniMax H3 Deployment & Provider Suite', () => {
  const tempDirs: string[] = [];
  const servers: http.Server[] = [];

  async function makeTempDir(prefix: string): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  async function addWeightFixture(root: string) {
    for (const file of ['tokenizer/tokenizer.json', 'transformer/config.json', 'transformer/model.safetensors',
      'text_encoder/model.safetensors', 'video_vae/source/model.safetensors', 'audio_vae/model.safetensors']) {
      const target = path.join(root, 'FL2VA', file);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, '{}');
    }
  }

  async function startMockServer(
    handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
  ): Promise<{ server: http.Server; baseUrl: string }> {
    const server = http.createServer(handler);
    servers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
  }

  after(async () => {
    for (const s of servers) {
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('stops only a launcher owned by this sidecar without claiming an existing engine', {
    skip: process.platform === 'win32' && 'Uses a POSIX launcher fixture',
    timeout: 10000,
  }, async t => {
    const root = await makeTempDir('opentv-h3-stop-');
    t.mock.method(os, 'homedir', () => root);
    const scripts = path.join(root, 'scripts', 'local-h3');
    await mkdir(scripts, { recursive: true });
    await writeFile(path.join(scripts, 'start-h3.sh'), [
      'test "$OPENTV_MANAGED_H3" = 1 || exit 1',
      'echo "OpenTV supervising engine"',
      'exec sleep 30',
    ].join('\n'));
    assert.equal(await stopLocalH3(), false);
    t.after(async () => { await stopLocalH3(); });
    await launchLocalH3StartScript(root);
    let state = await getLocalH3LaunchStatus();
    while (state.running) {
      await delay(20, undefined, { signal: t.signal });
      state = await getLocalH3LaunchStatus();
    }
    assert.equal(state.managed, true);
    assert.ok(state.pid);
    assert.equal(await stopLocalH3(), true);
    assert.throws(() => process.kill(state.pid!, 0));
    assert.equal(await stopLocalH3(), false);
  });

  it('launches PowerShell from a path with spaces and maps the Unix-only h3c engine to auto', {
    skip: process.platform !== 'win32' && 'Requires Windows PowerShell',
    timeout: 15_000,
  }, async t => {
    const root = await makeTempDir('opentv h3 launcher-');
    t.mock.method(os, 'homedir', () => root);
    const scripts = path.join(root, 'scripts', 'local-h3');
    await mkdir(scripts, { recursive: true });
    // Exercise the real launcher without starting a model or downloading weights.
    await writeFile(path.join(scripts, 'start-h3.ps1'), `
      param($Mirror, $Engine, [int]$Port)
      $ErrorActionPreference = 'Stop'
      $result = "fixture $Mirror $Engine $Port"
      [IO.File]::WriteAllText((Join-Path $PSScriptRoot 'result.txt'), $result)
      Write-Host $result
    `);
    const launch = await launchLocalH3StartScript(root, { mirror: 'cn', engine: 'h3c', port: 8199 });
    assert.equal(launch.started, true);
    assert.match(launch.command, /^powershell\.exe -NoProfile /);
    let status = await getLocalH3LaunchStatus();
    while (status.exitCode === null && !t.signal.aborted) {
      await delay(50, undefined, { signal: t.signal });
      status = await getLocalH3LaunchStatus();
    }
    assert.equal(status.exitCode, 0, status.lines.join('\n'));
    assert.ok(status.lines.includes('fixture cn auto 8199'), JSON.stringify(status.lines));
    const result = await readFile(path.join(scripts, 'result.txt'), 'utf8');
    assert.equal(result, 'fixture cn auto 8199');
  });

  it('OPEND-7356 stops before git, make or registration on low disk or an unusable SDK', {
    skip: process.platform === 'win32' && 'Uses POSIX executable fixtures',
  }, async () => {
    const home = await makeTempDir('opentv-h3-preflight-');
    const preload = path.join(home, 'disk.mjs');
    await writeFile(preload, `
      import fs from 'node:fs';
      import { syncBuiltinESMExports } from 'node:module';
      fs.statfsSync = () => ({ bavail: Number(process.env.FREE_GB), bsize: 1024 ** 3 });
      syncBuiltinESMExports();
      globalThis.fetch = async () => ({ ok: false });
    `);
    for (const [name, body] of Object.entries({
      uname: 'echo Darwin',
      clang: 'exit 1',
      du: 'echo 83886080',
      git: 'touch "$HOME/unexpected"; exit 1',
      make: 'touch "$HOME/unexpected"; exit 1',
      curl: 'exit 1',
    })) {
      await writeFile(path.join(home, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    }
    const run = (freeGb: number, ...args: string[]) =>
      execFileAsync('bash', ['scripts/local-h3/start-h3.sh', '--engine', 'h3c', ...args], {
        cwd: REPO_ROOT, timeout: 10_000,
        env: {
          ...process.env, HOME: home, PATH: `${home}:${process.env.PATH}`, FREE_GB: String(freeGb),
          OPENTV_CONFIG_PATH: path.join(home, 'config.json'), NODE_OPTIONS: `--import="${preload}"`,
        },
      });
    await assert.rejects(run(69.2), { code: 20, stdout: /磁盘空间不足.*69\.2.*135 GB.*--offline-dir/s });
    await assert.rejects(run(150), { code: 21, stdout: /SDK.*Command Line Tools/s });
    const weights = path.join(home, '.opentv', 'local-h3', 'models', 'MiniMax-H3');
    await mkdir(weights, { recursive: true });
    await writeFile(path.join(weights, '.fl2va-complete'), 'ok');
    await writeFile(path.join(weights, 'unrelated.bin'), 'unrelated');
    await assert.rejects(run(65), { code: 20 });
    await addWeightFixture(weights);
    await assert.rejects(run(5), { code: 21 });
    await assert.rejects(readFile(path.join(home, 'unexpected')), { code: 'ENOENT' });
    await assert.rejects(readFile(path.join(home, 'config.json')), { code: 'ENOENT' });
  });

  it('OPEND-7356 retries a checkout at the pinned revision and reports a failed rebuild', {
    skip: process.platform === 'win32' && 'Uses POSIX executable fixtures',
  }, async () => {
    const home = await makeTempDir('opentv-h3-retry-');
    await mkdir(path.join(home, 'h3.c', '.git'), { recursive: true });
    for (const [name, body] of Object.entries({
      clang: 'exit 0',
      git: 'echo "$*" >> "$HOME/calls"; test "$3" != cat-file',
      make: 'echo "$*" >> "$HOME/calls"; exit 2',
    })) {
      await writeFile(path.join(home, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    }
    const setup = ['scripts/local-h3/setup-h3.sh', '--install-dir', home, '--build-only'];
    await assert.rejects(execFileAsync('bash', setup, {
      cwd: REPO_ROOT, timeout: 10_000,
      env: { ...process.env, HOME: home, PATH: `${home}:${process.env.PATH}`, OPENTV_CONFIG_PATH: path.join(home, 'config.json') },
    }), { code: 22, stdout: /编译或启动检查失败/ });
    const calls = await readFile(path.join(home, 'calls'), 'utf8');
    const revision = calls.match(/fetch --depth 1 https:\/\/github\.com\/antirez\/h3\.c\.git ([a-f0-9]{40})\n/)?.[1];
    assert.ok(revision && calls.includes(`checkout --detach ${revision}`));
    assert.match(calls, /-B .* -include h3-compat\.h/);
    assert.doesNotMatch(calls, /pull/);
    await assert.rejects(readFile(path.join(home, 'config.json')), { code: 'ENOENT' });
  });

  it('doctor-h3.mjs --json returns a valid LocalH3DoctorReport', async () => {
    const doctorPath = path.join(REPO_ROOT, 'scripts', 'local-h3', 'doctor-h3.mjs');
    const { stdout } = await execFileAsync(process.execPath, [doctorPath, '--json'], {
      cwd: REPO_ROOT,
      timeout: 10_000,
    });

    const report = JSON.parse(stdout) as LocalH3DoctorReport;
    assert.ok(typeof report.checkedAt === 'string' && report.checkedAt.includes('T'));
    assert.ok(['darwin', 'win32', 'linux'].includes(report.hardware.platform));
    assert.ok(typeof report.hardware.arch === 'string' && report.hardware.arch.length > 0);
    assert.ok(typeof report.hardware.totalRamGb === 'number' && report.hardware.totalRamGb > 0);
    assert.ok(typeof report.hardware.freeDiskGb === 'number' && report.hardware.freeDiskGb >= 0);
    assert.ok(['nvidia', 'apple', 'amd', 'intel', 'unknown'].includes(report.hardware.gpuVendor));
    assert.equal(typeof report.hardware.appleSilicon, 'boolean');

    assert.ok(Array.isArray(report.services) && report.services.length === 4);
    const engines = report.services.map((s) => s.engine).sort();
    assert.deepEqual(engines, ['comfyui', 'freevideo', 'h3c', 'sglang']);

    assert.ok(
      ['freevideo', 'comfyui', 'sglang', 'h3c', 'cloud-fallback'].includes(report.recommendedEngine),
    );
    assert.ok(
      typeof report.recommendationCode === 'string' && report.recommendationCode.length > 0,
      'Expected doctor-h3.mjs to emit structured recommendationCode',
    );
    assert.equal(typeof report.canRunLocally, 'boolean');
    assert.ok(report.summary.length > 10);
    assert.ok(report.setupCommand.includes('setup-h3'));
    assert.ok(report.cnSetupCommand.includes('cn'));
    assert.ok(report.startCommand.includes('start-h3'));

    // Also verify runLocalH3Doctor wrapper
    clearLocalH3DoctorCache();
    const viaModule = await runLocalH3Doctor(REPO_ROOT, { refresh: true });
    assert.equal(viaModule.hardware.platform, report.hardware.platform);
    assert.equal(viaModule.services.length, 4);
  });

  it('doctor-h3.mjs does not report h3c as running while transformer shards are still downloading', async () => {
    const fakeInstallDir = await makeTempDir('opentv-h3c-partial-');
    const h3BinDir = path.join(fakeInstallDir, 'h3.c');
    const transformerDir = path.join(fakeInstallDir, 'models', 'MiniMax-H3', 'FL2VA', 'transformer');
    await mkdir(h3BinDir, { recursive: true });
    await mkdir(transformerDir, { recursive: true });

    const fakeH3Bin = path.join(h3BinDir, process.platform === 'win32' ? 'h3.exe' : 'h3');
    await writeFile(fakeH3Bin, '#!/bin/sh\nexit 0\n', 'utf8');
    await chmod(fakeH3Bin, 0o755);
    await writeFile(path.join(transformerDir, 'config.json'), '{}', 'utf8');
    await writeFile(path.join(transformerDir, 'model-00001-of-00013.safetensors'), 'partial-1', 'utf8');
    await writeFile(path.join(transformerDir, 'model-00002-of-00013.safetensors.incomplete'), 'wip', 'utf8');

    const doctorPath = path.join(REPO_ROOT, 'scripts', 'local-h3', 'doctor-h3.mjs');
    const partialOut = await execFileAsync(
      process.execPath,
      [doctorPath, '--json', '--install-dir', fakeInstallDir],
      { cwd: REPO_ROOT, timeout: 10_000 },
    );
    const partialReport = JSON.parse(partialOut.stdout) as LocalH3DoctorReport;
    const partialH3c = partialReport.services.find((s) => s.engine === 'h3c');
    assert.equal(partialH3c?.installed, true);
    assert.equal(partialH3c?.running, false, 'partial sharded download must NOT report h3c as running');

    await rm(path.join(transformerDir, 'model-00002-of-00013.safetensors.incomplete'));
    await writeFile(path.join(fakeInstallDir, 'models', 'MiniMax-H3', '.fl2va-complete'), 'ok\n', 'utf8');
    const stale = await execFileAsync(process.execPath, [doctorPath, '--json', '--install-dir', fakeInstallDir]);
    assert.equal(JSON.parse(stale.stdout).services.find((service: { engine: string }) => service.engine === 'h3c').running, false);
    await rm(path.join(transformerDir, 'model-00001-of-00013.safetensors'));
    await addWeightFixture(path.join(fakeInstallDir, 'models', 'MiniMax-H3'));
    const readyOut = await execFileAsync(
      process.execPath,
      [doctorPath, '--json', '--install-dir', fakeInstallDir],
      { cwd: REPO_ROOT, timeout: 10_000 },
    );
    const readyReport = JSON.parse(readyOut.stdout) as LocalH3DoctorReport;
    const readyH3c = readyReport.services.find((s) => s.engine === 'h3c');
    assert.equal(readyH3c?.running, true);
  });

  it('register-h3.mjs upserts local-minimax-h3 while preserving existing providers, API keys, and customAgents', async () => {
    const tmp = await makeTempDir('opentv-reg-h3-');
    const cfgPath = path.join(tmp, 'config.json');
    const registerPath = path.join(REPO_ROOT, 'scripts', 'local-h3', 'register-h3.mjs');

    const initialConfig = {
      providers: [
        {
          id: 'atlascloud',
          kind: 'atlascloud',
          name: 'AtlasCloud',
          enabled: true,
          baseUrl: 'https://api.atlascloud.ai',
          apiKey: 'secret-atlas-key-123',
        },
        {
          id: 'fal',
          kind: 'fal',
          name: 'fal.ai',
          enabled: true,
          apiKey: 'secret-fal-key-456',
        },
      ],
      customAgents: [
        {
          id: 'my-agent',
          label: 'My Custom Agent',
          bin: '/usr/local/bin/my-agent',
        },
      ],
      extraFlag: 'preserve-me',
    };
    await writeFile(cfgPath, JSON.stringify(initialConfig, null, 2), 'utf8');

    // First registration (freevideo)
    await execFileAsync(process.execPath, [
      registerPath,
      '--config',
      cfgPath,
      '--base-url',
      'http://127.0.0.1:8188',
      '--engine',
      'freevideo',
    ]);

    const afterFirst = JSON.parse(await readFile(cfgPath, 'utf8')) as {
      providers: ProviderConfig[];
      customAgents: Array<{ id: string; bin: string }>;
      extraFlag: string;
    };

    assert.equal(afterFirst.extraFlag, 'preserve-me');
    assert.equal(afterFirst.customAgents.length, 1);
    assert.equal(afterFirst.customAgents[0].id, 'my-agent');
    assert.equal(afterFirst.providers.length, 3);

    const atlas = afterFirst.providers.find((p) => p.id === 'atlascloud');
    const fal = afterFirst.providers.find((p) => p.id === 'fal');
    const localH3 = afterFirst.providers.find((p) => p.id === 'local-minimax-h3');

    assert.equal(atlas?.apiKey, 'secret-atlas-key-123');
    assert.equal(fal?.apiKey, 'secret-fal-key-456');
    assert.ok(localH3);
    assert.equal(localH3.kind, 'local-video');
    assert.equal(localH3.name, 'Local MiniMax H3 (Free)');
    assert.equal(localH3.enabled, true);
    assert.equal(localH3.baseUrl, 'http://127.0.0.1:8188');
    assert.equal(localH3.notes, 'engine=freevideo');

    // Second registration (idempotent upsert switching to h3c with extra flags)
    await execFileAsync(process.execPath, [
      registerPath,
      '--config',
      cfgPath,
      '--base-url',
      'h3c:///tmp/models/MiniMax-H3',
      '--engine',
      'h3c',
      '--h3c-bin',
      '/tmp/h3.c/h3',
      '--h3c-model-dir',
      '/tmp/models/MiniMax-H3',
    ]);

    const afterSecond = JSON.parse(await readFile(cfgPath, 'utf8')) as {
      providers: ProviderConfig[];
    };
    assert.equal(afterSecond.providers.length, 3);
    const updated = afterSecond.providers.find((p) => p.id === 'local-minimax-h3');
    assert.equal(updated?.baseUrl, 'h3c:///tmp/models/MiniMax-H3');
    assert.ok(updated?.notes?.includes('engine=h3c'));
    assert.ok(updated?.notes?.includes('h3cBin=/tmp/h3.c/h3'));
    assert.ok(updated?.notes?.includes('h3cModelDir=/tmp/models/MiniMax-H3'));
  });

  it('listLocalVideoModels returns $0 local MiniMax H3 models and detectLocalVideoEngine classifies engines', () => {
    const provider: ProviderConfig = {
      id: 'local-minimax-h3',
      kind: 'local-video',
      name: 'Local MiniMax H3 (Free)',
      enabled: true,
      baseUrl: 'http://127.0.0.1:8188',
      notes: 'engine=freevideo',
    };

    const models = listLocalVideoModels(provider);
    assert.equal(models.length, 3);
    for (const m of models) {
      assert.equal(m.priceUsd, 0);
      assert.equal(m.priceLabel, 'Local · Free');
      assert.equal(m.costTier, 'budget-10x');
      assert.equal(m.providerKind, 'local-video');
    }

    const fl2va = models.find((m) => m.id === 'local/minimax-h3-fl2va');
    const ref2va = models.find((m) => m.id === 'local/minimax-h3-ref2va');
    const img = models.find((m) => m.id === 'local/minimax-h3-image');
    assert.ok(fl2va?.supportsAudioOutput && fl2va?.supportsFirstLastFrame);
    assert.ok(fl2va?.aliases?.includes('local-h3'));
    assert.ok(ref2va?.supportsReferenceImages && ref2va?.supportsAudioOutput);
    assert.equal(img?.modality, 'image');

    assert.equal(detectLocalVideoEngine({ baseUrl: 'http://127.0.0.1:8188', notes: 'engine=freevideo' }), 'freevideo');
    assert.equal(detectLocalVideoEngine({ baseUrl: 'http://127.0.0.1:8188', notes: 'engine=comfyui' }), 'comfyui');
    assert.equal(detectLocalVideoEngine({ baseUrl: 'http://127.0.0.1:30000' }), 'sglang');
    assert.equal(detectLocalVideoEngine({ baseUrl: 'h3c:///models/h3' }), 'h3c');
  });

  it('Completes ComfyUI/FreeVideo full round-trip (/system_stats + /upload/image + /prompt + /history + /view)', async () => {
    let uploadCount = 0;
    let historyCalls = 0;
    let submittedWorkflow: Record<string, unknown> | null = null;

    const { baseUrl } = await startMockServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');

      if (req.method === 'GET' && url.pathname === '/system_stats') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            system: { comfyui_version: '0.3.20-freevideo' },
            devices: [{ name: 'Mock NVIDIA RTX 4090' }],
          }),
        );
        return;
      }

      if (req.method === 'GET' && url.pathname === '/object_info') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            FreeVideoMiniMaxH3: { input: { required: {} } },
            SaveVideo: { input: { required: {} } },
          }),
        );
        return;
      }

      if (req.method === 'POST' && url.pathname === '/upload/image') {
        uploadCount++;
        req.resume();
        req.on('end', () => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ name: `uploaded_${uploadCount}.png`, subfolder: '' }));
        });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/prompt') {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
            prompt: Record<string, unknown>;
          };
          submittedWorkflow = parsed.prompt;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ prompt_id: 'mock-prompt-42' }));
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/history/mock-prompt-42') {
        historyCalls++;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (historyCalls === 1) {
          res.end(JSON.stringify({}));
          return;
        }
        res.end(
          JSON.stringify({
            'mock-prompt-42': {
              status: { status_str: 'success', completed: true },
              outputs: {
                '4': {
                  gifs: [
                    {
                      filename: 'opentv_h3_0001.mp4',
                      subfolder: '',
                      type: 'output',
                      format: 'video/h264-mp4',
                    },
                  ],
                },
              },
            },
          }),
        );
        return;
      }

      if (req.method === 'GET' && url.pathname === '/view') {
        assert.equal(url.searchParams.get('filename'), 'opentv_h3_0001.mp4');
        res.writeHead(200, { 'Content-Type': 'video/mp4' });
        res.end(SYNTHETIC_MP4);
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    });

    const provider: ProviderConfig = {
      id: 'local-minimax-h3',
      kind: 'local-video',
      name: 'Local MiniMax H3 (Free)',
      enabled: true,
      baseUrl,
      notes: 'engine=freevideo',
    };

    const testRes = await testLocalVideoConnection(provider);
    assert.equal(testRes.ok, true);
    assert.ok(testRes.message.includes('FreeVideo'));
    assert.equal(testRes.modelCount, 3);

    const progressMsgs: string[] = [];
    const genRes = await generateLocalVideo({
      baseUrl,
      notes: 'engine=freevideo',
      model: 'local/minimax-h3-fl2va',
      prompt: 'Neon rain alley, heroine turns toward camera',
      image: SYNTHETIC_PNG,
      lastImage: SYNTHETIC_PNG,
      duration: 5,
      aspectRatio: '16:9',
      resolution: '720p',
      seed: 12345,
      onProgress: (msg) => {
        progressMsgs.push(msg);
      },
    });

    assert.equal(uploadCount, 2);
    assert.ok(historyCalls >= 2);
    assert.ok(submittedWorkflow !== null);
    assert.equal(genRes.predictionId, 'mock-prompt-42');
    assert.equal(genRes.outputs.length, 1);
    assert.equal(genRes.outputs[0].mimeType, 'video/mp4');
    assert.deepEqual(genRes.outputs[0].buffer, SYNTHETIC_MP4);
    assert.ok(progressMsgs.length >= 2);
  });

  it('Completes SGLang /v1/videos async polling round-trip', async () => {
    let pollCount = 0;

    const { baseUrl } = await startMockServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');

      if (req.method === 'GET' && url.pathname === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'minimax-h3' }] }));
        return;
      }

      if (req.method === 'POST' && url.pathname === '/v1/videos') {
        req.resume();
        req.on('end', () => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ id: 'sgl-job-99', status: 'queued' }));
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/v1/videos/sgl-job-99') {
        pollCount++;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (pollCount < 2) {
          res.end(JSON.stringify({ id: 'sgl-job-99', status: 'in_progress' }));
        } else {
          res.end(
            JSON.stringify({
              id: 'sgl-job-99',
              status: 'completed',
              video_url: '/files/sgl-job-99.mp4',
            }),
          );
        }
        return;
      }

      if (req.method === 'GET' && url.pathname === '/files/sgl-job-99.mp4') {
        res.writeHead(200, { 'Content-Type': 'video/mp4' });
        res.end(SYNTHETIC_MP4);
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    });

    const provider: ProviderConfig = {
      id: 'local-minimax-h3',
      kind: 'local-video',
      name: 'Local MiniMax H3 (SGLang)',
      enabled: true,
      baseUrl,
      notes: 'engine=sglang',
    };

    const testRes = await testLocalVideoConnection(provider);
    assert.equal(testRes.ok, true);
    assert.ok(testRes.message.includes('SGLang'));

    const genRes = await generateLocalVideo({
      baseUrl,
      notes: 'engine=sglang',
      model: 'local/minimax-h3-fl2va',
      prompt: 'Drone shot over misty mountains at sunrise',
      duration: 4,
      resolution: '720p',
      aspectRatio: '16:9',
    });

    assert.ok(pollCount >= 2);
    assert.equal(genRes.predictionId, 'sgl-job-99');
    assert.equal(genRes.outputs.length, 1);
    assert.equal(genRes.outputs[0].mimeType, 'video/mp4');
    assert.deepEqual(genRes.outputs[0].buffer, SYNTHETIC_MP4);
  });

  it('Completes h3.c CLI adapter round-trip using a mock executable', {
    skip: process.platform === 'win32' && 'Uses POSIX executable fixtures',
  }, async () => {

    const tmp = await makeTempDir('opentv-h3c-mock-');
    const mockModelDir = path.join(tmp, 'MiniMax-H3');
    const mockBin = path.join(tmp, 'h3');

    await writeFile(
      mockBin,
      [
        '#!/usr/bin/env node',
        'import { writeFileSync, realpathSync } from "node:fs";',
        'import path from "node:path";',
        'const args = process.argv.slice(2);',
        'if (args.includes("--help")) { console.log("mock h3.c usage"); process.exit(0); }',
        'if (realpathSync(process.cwd()) !== realpathSync(path.dirname(process.argv[1]))) {',
        '  console.error("wrong cwd:", process.cwd());',
        '  process.exit(3);',
        '}',
        'const w = Number(args[args.indexOf("--width") + 1]);',
        'const h = Number(args[args.indexOf("--height") + 1]);',
        'if (!Number.isFinite(w) || !Number.isFinite(h) || w % 32 !== 0 || h % 32 !== 0 || w * h > 768 * 1344) {',
        '  console.error("invalid h3.c dimensions:", w, h);',
        '  process.exit(4);',
        '}',
        'const outIdx = args.indexOf("-o");',
        'if (outIdx < 0 || !args[outIdx + 1]) process.exit(2);',
        `writeFileSync(args[outIdx + 1], Buffer.from(${JSON.stringify([...SYNTHETIC_MP4])}));`,
        'console.error("step 1/1 done");',
      ].join('\n'),
      'utf8',
    );
    await chmod(mockBin, 0o755);

    const provider: ProviderConfig = {
      id: 'local-minimax-h3',
      kind: 'local-video',
      name: 'Local MiniMax H3 (h3.c)',
      enabled: true,
      baseUrl: `h3c://${mockModelDir}`,
      notes: `engine=h3c; h3cBin=${mockBin}; h3cModelDir=${mockModelDir}`,
    };

    const connRes = await testLocalVideoConnection(provider);
    assert.equal(connRes.ok, true);
    assert.ok(connRes.message.includes('h3.c'));

    for (const resolution of ['480p', '720p', '1080p']) {
      const genRes = await generateLocalVideo({
        baseUrl: provider.baseUrl,
        notes: provider.notes,
        model: 'local/minimax-h3-fl2va',
        prompt: 'A glowing paper lantern drifting over a quiet lake',
        image: SYNTHETIC_PNG,
        duration: 2,
        aspectRatio: '16:9',
        resolution,
      });

      assert.equal(genRes.outputs.length, 1);
      assert.equal(genRes.outputs[0].mimeType, 'video/mp4');
      assert.deepEqual(genRes.outputs[0].buffer, SYNTHETIC_MP4);
    }
  });
});
