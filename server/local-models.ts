// Local model inventory, auto-mirror selection (HuggingFace <-> hf-mirror),
// exact byte-level speed telemetry, deterministic HTTP Range multi-file resumable downloader,
// and safe weight-only cleanup.

import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { lstat, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DESKDIVE_DIR = path.join(os.homedir(), '.config', 'deskdive');
const DEXTER_MODEL_DIR =
  process.env.OPENTV_DEXTER_MODEL_DIR?.trim() || path.join(DESKDIVE_DIR, 'dexter', 'Dexter-1-0.8B');
const MANIFEST_FILENAME = '.opendive-manifest.json';

export const BUILTIN_LOCAL_VLM_MODEL_ID = 'qwen2.5-vl-7b';
export const BUILTIN_LOCAL_VLM_PORT = 8086;
export const BUILTIN_LOCAL_VLM_BASE_URL = `http://127.0.0.1:${BUILTIN_LOCAL_VLM_PORT}`;
export const BUILTIN_LOCAL_VLM_CHAT_URL = `${BUILTIN_LOCAL_VLM_BASE_URL}/v1/chat/completions`;
export const BUILTIN_LOCAL_VLM_DIR = path.join(DESKDIVE_DIR, 'mlx-vlm', 'qwen2.5-vl-7b-4bit');
const BUILTIN_LOCAL_VLM_VENV_PY = path.join(DESKDIVE_DIR, 'mlx-vlm', '.venv', 'bin', 'python');
const BUILTIN_LOCAL_VLM_SCRIPT_USER = path.join(DESKDIVE_DIR, 'mlx-vlm', 'server.py');
const BUILTIN_LOCAL_VLM_SCRIPT_REPO = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  'scripts',
  'mlx_vlm_server.py',
);

export interface LocalModelEntry {
  id: string;
  name: string;
  role: string;
  tier: 'core' | 'optional' | 'global';
  format: string;
  expectedMb: number;
  installedMb: number;
  installed: boolean;
  partial: boolean;
  running: boolean;
  starting?: boolean;
  canStart?: boolean;
  runtimeReady?: boolean;
  deletable: boolean;
  canDownload: boolean;
  localPath: string;
  downloadState: 'idle' | 'downloading' | 'paused' | 'error';
  downloadPercent: number;
  speedMbPerSec: number;
  mirrorLabel?: string;
  downloadError?: string;
}

interface ModelSpec {
  id: string;
  name: string;
  nameEn?: string;
  role: string;
  roleEn: string;
  tier: 'core' | 'optional' | 'global';
  format: string;
  expectedMb: number;
  localPath: string;
  weightSubpaths?: string[];
  healthUrl?: string;
  deletable: boolean;
  hfRepo: string;
  hfRevision?: string;
  hfFile?: string;
}

const MODEL_SPECS: ModelSpec[] = [
  {
    id: 'streaming-asr',
    name: 'Zipformer 流式语音',
    nameEn: 'Zipformer Streaming ASR',
    role: '中文实时流式识别（边说边出字）',
    roleEn: 'Real-time bilingual ZH/EN streaming speech recognition',
    tier: 'core',
    format: 'ONNX fp32',
    expectedMb: 530,
    localPath: path.join(
      DESKDIVE_DIR,
      'streaming-asr',
      'sherpa-onnx-streaming-zipformer-bilingual-zh-en-2023-02-20',
    ),
    healthUrl: 'http://127.0.0.1:8082/',
    deletable: true,
    hfRepo: 'csukuangfj/sherpa-onnx-streaming-zipformer-bilingual-zh-en-2023-02-20',
  },
  {
    id: 'livekit-eou',
    name: 'LiveKit Turn-Detector',
    nameEn: 'LiveKit Turn-Detector',
    role: '6ms 多语种语义断句（中英日欧 14 语通用）',
    roleEn: '6ms multilingual semantic turn-end detection (14 languages)',
    tier: 'core',
    format: 'ONNX q8',
    expectedMb: 389,
    localPath: path.join(DESKDIVE_DIR, 'turn-detector'),
    weightSubpaths: ['onnx', 'tokenizer.json', 'tokenizer_config.json', 'languages.json', MANIFEST_FILENAME],
    healthUrl: 'http://127.0.0.1:8085/',
    deletable: true,
    hfRepo: 'livekit/turn-detector',
    hfRevision: 'v0.4.1-intl',
  },
  {
    id: 'sensevoice',
    name: 'SenseVoiceSmall',
    nameEn: 'SenseVoiceSmall',
    role: '停顿标点精修与高准中英混说识别',
    roleEn: 'High-accuracy multilingual utterance ASR with punctuation',
    tier: 'optional',
    format: 'ONNX int8',
    expectedMb: 230,
    localPath: path.join(
      DESKDIVE_DIR,
      'sensevoice',
      'sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17',
    ),
    healthUrl: 'http://127.0.0.1:8081/',
    deletable: true,
    hfRepo: 'csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17',
  },
  {
    id: 'dexter-0.8b',
    name: 'Dexter-1-0.8B',
    nameEn: 'Dexter-1-0.8B',
    role: '本地视觉鼠标指针（无元素表时做画布视觉精修）',
    roleEn: 'Local visual pointer grounding model (~245ms/step on MLX)',
    tier: 'optional',
    format: 'MLX fp16',
    expectedMb: 4250,
    localPath: DEXTER_MODEL_DIR,
    healthUrl: 'http://127.0.0.1:8084/',
    deletable: true,
    hfRepo: 'SteelmanLabs/Dexter-1-0.8B',
  },
  {
    id: 'whisper-base-global',
    name: 'Whisper Base (多语种)',
    nameEn: 'Whisper Base (Multilingual)',
    role: '海外主流轻量语音模型（英文/多语种，支持断点续传）',
    roleEn: 'Lightweight global English & multilingual speech model',
    tier: 'global',
    format: 'GGML q8',
    expectedMb: 141,
    localPath: path.join(DESKDIVE_DIR, 'models', 'whisper-base-global'),
    deletable: true,
    hfRepo: 'ggerganov/whisper.cpp',
    hfFile: 'ggml-base.bin',
  },
  {
    id: BUILTIN_LOCAL_VLM_MODEL_ID,
    name: 'Qwen2.5-VL-7B-Instruct',
    nameEn: 'Qwen2.5-VL-7B-Instruct',
    role: '内置纯离线看屏大脑（零 Ollama 依赖，Apple Silicon MLX 直跑）',
    roleEn: 'Built-in offline vision brain (Zero Ollama, Apple Silicon MLX)',
    tier: 'optional',
    format: 'MLX 4-bit',
    expectedMb: 5392,
    localPath: BUILTIN_LOCAL_VLM_DIR,
    healthUrl: `${BUILTIN_LOCAL_VLM_BASE_URL}/v1/models`,
    deletable: true,
    hfRepo: 'mlx-community/Qwen2.5-VL-7B-Instruct-4bit',
  },
];

interface ByteSample {
  t: number;
  bytes: number;
}

interface ActiveDownload {
  proc: ChildProcess;
  state: 'downloading' | 'paused' | 'error';
  mirrorLabel: string;
  error?: string;
  startedAt: number;
  initialBytes: number;
  samples: ByteSample[];
  speedMbPerSec: number;
}

const activeDownloads = new Map<string, ActiveDownload>();

// Auto-select fastest reachable HuggingFace endpoint (overseas direct vs CN hf-mirror).
async function resolveBestMirror(): Promise<{ endpoint: string; label: string }> {
  if (process.env.HF_ENDPOINT?.trim()) {
    const custom = process.env.HF_ENDPOINT.trim().replace(/\/+$/, '');
    return {
      endpoint: custom,
      label: custom.includes('hf-mirror') ? '国内镜像 (hf-mirror)' : '自定义镜像',
    };
  }
  const probe = async (
    endpoint: string,
    label: string,
  ): Promise<{ endpoint: string; label: string; ms: number } | null> => {
    const t0 = performance.now();
    try {
      const res = await fetch(`${endpoint}/api/models/ggerganov/whisper.cpp`, {
        method: 'HEAD',
        signal: AbortSignal.timeout(1400),
      });
      if (res.ok || res.status === 302 || res.status === 301) {
        return { endpoint, label, ms: performance.now() - t0 };
      }
      return null;
    } catch {
      return null;
    }
  };
  const [direct, mirror] = await Promise.all([
    probe('https://huggingface.co', '海外直连 (HuggingFace)'),
    probe('https://hf-mirror.com', '国内镜像 (hf-mirror)'),
  ]);
  if (direct && mirror) {
    return direct.ms <= mirror.ms + 150 ? direct : mirror;
  }
  if (mirror) return mirror;
  if (direct) return direct;
  return { endpoint: 'https://hf-mirror.com', label: '国内镜像 (hf-mirror)' };
}

// Read exact total bytes recorded in .opendive-manifest.json (written before downloading).
function readManifestTotalMb(localPath: string): number | null {
  const mf = path.join(localPath, MANIFEST_FILENAME);
  if (!existsSync(mf)) return null;
  try {
    const data = JSON.parse(readFileSync(mf, 'utf8')) as { totalBytes?: number };
    if (typeof data.totalBytes === 'number' && data.totalBytes > 0) {
      return Math.round(data.totalBytes / (1024 * 1024));
    }
  } catch {
    // Ignore malformed manifest.
  }
  return null;
}

// Recursively sum exact model weight bytes (skips .cache & manifest metadata so progress is never inflated).
async function sumBytesRecursive(targetPath: string, depth = 0): Promise<number> {
  if (depth > 8 || !existsSync(targetPath)) return 0;
  const base = path.basename(targetPath);
  if (base === '.cache' || base === MANIFEST_FILENAME) return 0;
  try {
    const st = await lstat(targetPath);
    if (st.isFile()) return st.size;
    if (!st.isDirectory()) return 0;
    const entries = await readdir(targetPath);
    let total = 0;
    for (const name of entries) {
      if (name === '.cache' || name === MANIFEST_FILENAME) continue;
      total += await sumBytesRecursive(path.join(targetPath, name), depth + 1);
    }
    return total;
  } catch {
    return 0;
  }
}

async function getSpecWeightBytes(spec: ModelSpec): Promise<number> {
  if (spec.weightSubpaths && spec.weightSubpaths.length > 0) {
    let sum = 0;
    for (const sub of spec.weightSubpaths) {
      if (sub === MANIFEST_FILENAME) continue;
      sum += await sumBytesRecursive(path.join(spec.localPath, sub));
    }
    return sum;
  }
  return sumBytesRecursive(spec.localPath);
}

// Detect deterministic .part files for unfinished transfers.
async function hasPartFiles(targetPath: string, depth = 0): Promise<boolean> {
  if (depth > 6 || !existsSync(targetPath)) return false;
  const base = path.basename(targetPath);
  if (base === '.cache') return false;
  try {
    const st = await lstat(targetPath);
    if (st.isFile()) return targetPath.endsWith('.part');
    if (!st.isDirectory()) return false;
    const entries = await readdir(targetPath);
    for (const name of entries) {
      if (name === '.cache') continue;
      if (name.endsWith('.part')) return true;
      if (await hasPartFiles(path.join(targetPath, name), depth + 1)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function isHealthy(url?: string): Promise<boolean> {
  if (!url) return false;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(500) });
    return res.ok;
  } catch {
    return false;
  }
}

export async function listLocalModels(locale?: string): Promise<{
  models: LocalModelEntry[];
  totalInstalledMb: number;
}> {
  const isZh = !locale || locale.toLowerCase().startsWith('zh');
  const now = Date.now();
  const entries = await Promise.all(
    MODEL_SPECS.map(async (spec): Promise<LocalModelEntry> => {
      const [bytes, running, hasParts] = await Promise.all([
        getSpecWeightBytes(spec),
        isHealthy(spec.healthUrl),
        hasPartFiles(spec.localPath),
      ]);
      const installedMbExact = bytes / (1024 * 1024);
      const manifestMb = readManifestTotalMb(spec.localPath);
      const expectedMb = manifestMb ?? spec.expectedMb;
      const dl = activeDownloads.get(spec.id);
      const isDownloading = dl?.state === 'downloading';

      // Sliding 6-second byte window for smooth, jitter-free MB/s telemetry.
      let speedMbPerSec = 0;
      if (dl && isDownloading) {
        dl.samples.push({ t: now, bytes });
        const cutoff = now - 6000;
        while (dl.samples.length > 2 && dl.samples[0].t < cutoff) {
          dl.samples.shift();
        }
        const oldest = dl.samples[0];
        const dtSec = (now - oldest.t) / 1000;
        const deltaBytes = bytes - oldest.bytes;
        if (dtSec >= 0.4 && deltaBytes > 0) {
          const instSpeed = deltaBytes / dtSec / (1024 * 1024);
          dl.speedMbPerSec =
            dl.speedMbPerSec > 0
              ? Math.round((dl.speedMbPerSec * 0.4 + instSpeed * 0.6) * 10) / 10
              : Math.round(instSpeed * 10) / 10;
        } else {
          const totalSec = (now - dl.startedAt) / 1000;
          const totalDelta = bytes - dl.initialBytes;
          if (totalSec >= 1 && totalDelta > 0) {
            dl.speedMbPerSec = Math.round((totalDelta / totalSec / (1024 * 1024)) * 10) / 10;
          }
        }
        speedMbPerSec = dl.speedMbPerSec;
      }

      const completionFile = spec.hfFile ? path.join(spec.localPath, spec.hfFile) : null;
      const hasCompleteFile = completionFile ? existsSync(completionFile) : false;

      const installed =
        !isDownloading &&
        !hasParts &&
        (completionFile ? hasCompleteFile : installedMbExact >= Math.max(20, expectedMb * 0.92));

      const partial = !isDownloading && !installed && (hasParts || installedMbExact >= 0.5);

      const clampedMb = isDownloading || partial ? Math.min(expectedMb, Math.round(installedMbExact)) : Math.round(installedMbExact);
      const downloadPercent = installed
        ? 100
        : isDownloading || partial
          ? Math.min(99, Math.max(1, Math.round((installedMbExact / Math.max(1, expectedMb)) * 100)))
          : 0;

      const downloadState: LocalModelEntry['downloadState'] = isDownloading
        ? 'downloading'
        : dl?.state === 'error'
          ? 'error'
          : partial
            ? 'paused'
            : 'idle';

      const localizeMirror = (raw?: string): string | undefined => {
        if (!raw || isZh) return raw;
        if (raw.includes('hf-mirror')) return 'China Mirror (hf-mirror)';
        if (raw.includes('HuggingFace')) return 'Direct (HuggingFace)';
        return 'Custom Mirror';
      };

      return {
        id: spec.id,
        name: isZh ? spec.name : (spec.nameEn || spec.name),
        role: isZh ? spec.role : spec.roleEn,
        tier: spec.tier,
        format: spec.format,
        expectedMb,
        installedMb: clampedMb,
        installed,
        partial,
        running: installed && running,
        ...(spec.id === BUILTIN_LOCAL_VLM_MODEL_ID
          ? {
              canStart: process.platform === 'darwin',
              starting: localVlmState.starting && !running,
              runtimeReady: existsSync(BUILTIN_LOCAL_VLM_VENV_PY),
            }
          : {}),
        deletable: spec.deletable,
        canDownload: true,
        localPath: spec.localPath,
        downloadState,
        downloadPercent,
        speedMbPerSec,
        ...(dl?.mirrorLabel ? { mirrorLabel: localizeMirror(dl.mirrorLabel) } : {}),
        ...(dl?.error ? { downloadError: dl.error } : {}),
      };
    }),
  );

  const totalInstalledMb = Math.round(entries.reduce((sum, m) => sum + m.installedMb, 0));
  return { models: entries, totalInstalledMb };
}

export async function startLocalModelDownload(
  id: string,
): Promise<{ ok: boolean; mirrorLabel?: string; error?: string }> {
  const spec = MODEL_SPECS.find((m) => m.id === id);
  if (!spec) {
    return { ok: false, error: '未知模型 ID' };
  }
  const existing = activeDownloads.get(id);
  if (existing?.state === 'downloading') {
    return { ok: true, mirrorLabel: existing.mirrorLabel };
  }

  const mirror = await resolveBestMirror();
  const rev = spec.hfRevision || 'main';
  const pyBin = existsSync(path.join(DESKDIVE_DIR, 'mlx-router', '.venv', 'bin', 'python'))
    ? path.join(DESKDIVE_DIR, 'mlx-router', '.venv', 'bin', 'python')
    : 'python3';

  // Deterministic, zero-orphan, byte-level HTTP Range resumable downloader for BOTH single-file and multi-file repos.
  // Works identically across pause, page refresh, backend restart, and mirror switches (hf-mirror <-> huggingface.co).
  const pyScript = [
    'import json, os, sys, urllib.parse, urllib.request',
    'endpoint, repo, rev, local_dir, single_file, manifest_name = sys.argv[1:7]',
    'os.makedirs(local_dir, exist_ok=True)',
    'headers_base = {"User-Agent": "OpenSkydive/1.0"}',
    'if single_file:',
    '  url = f"{endpoint}/{repo}/resolve/{rev}/{urllib.parse.quote(single_file)}"',
    '  req = urllib.request.Request(url, method="HEAD", headers=headers_base)',
    '  size = 0',
    '  try:',
    '    with urllib.request.urlopen(req, timeout=15) as r: size = int(r.headers.get("Content-Length") or 0)',
    '  except Exception: pass',
    '  files = [{"path": single_file, "size": size}]',
    'else:',
    '  tree_url = f"{endpoint}/api/models/{repo}/tree/{urllib.parse.quote(rev)}?recursive=true"',
    '  req = urllib.request.Request(tree_url, headers=headers_base)',
    '  with urllib.request.urlopen(req, timeout=20) as r: tree = json.loads(r.read().decode("utf-8"))',
    '  files = [{"path": f["path"], "size": int(f.get("size") or 0)} for f in tree if f.get("type") == "file"]',
    'total_bytes = sum(f["size"] for f in files)',
    'with open(os.path.join(local_dir, manifest_name), "w", encoding="utf-8") as mf:',
    '  json.dump({"repo": repo, "rev": rev, "totalBytes": total_bytes, "files": len(files)}, mf)',
    'for item in files:',
    '  rel = item["path"]',
    '  expected = item["size"]',
    '  final_path = os.path.join(local_dir, rel)',
    '  os.makedirs(os.path.dirname(final_path), exist_ok=True)',
    '  if os.path.exists(final_path) and (expected == 0 or os.path.getsize(final_path) == expected):',
    '    continue',
    '  part_path = final_path + ".part"',
    '  offset = os.path.getsize(part_path) if os.path.exists(part_path) else 0',
    '  if expected > 0 and offset > expected:',
    '    os.remove(part_path)',
    '    offset = 0',
    '  if expected > 0 and offset == expected:',
    '    os.replace(part_path, final_path)',
    '    continue',
    '  dl_url = f"{endpoint}/{repo}/resolve/{rev}/{urllib.parse.quote(rel)}"',
    '  h = dict(headers_base)',
    '  if offset > 0: h["Range"] = f"bytes={offset}-"',
    '  req = urllib.request.Request(dl_url, headers=h)',
    '  with urllib.request.urlopen(req, timeout=30) as resp:',
    '    status = getattr(resp, "status", 200)',
    '    mode = "ab" if (offset > 0 and status == 206) else "wb"',
    '    with open(part_path, mode) as out:',
    '      while True:',
    '        chunk = resp.read(262144)',
    '        if not chunk: break',
    '        out.write(chunk)',
    '        out.flush()',
    '  os.replace(part_path, final_path)',
  ].join('\n');

  const proc = spawn(
    pyBin,
    ['-c', pyScript, mirror.endpoint, spec.hfRepo, rev, spec.localPath, spec.hfFile || '', MANIFEST_FILENAME],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  const initialBytes = await getSpecWeightBytes(spec);
  const now = Date.now();
  const record: ActiveDownload = {
    proc,
    state: 'downloading',
    mirrorLabel: mirror.label,
    startedAt: now,
    initialBytes,
    samples: [{ t: now, bytes: initialBytes }],
    speedMbPerSec: 0,
  };
  activeDownloads.set(id, record);

  let stderrTail = '';
  proc.stderr?.on('data', (chunk: Buffer) => {
    stderrTail = (stderrTail + chunk.toString('utf8')).slice(-400);
  });

  proc.on('exit', (code, signal) => {
    const cur = activeDownloads.get(id);
    if (!cur || cur.proc !== proc) return;
    if (code === 0) {
      activeDownloads.delete(id);
    } else if (signal === 'SIGTERM' || cur.state === 'paused') {
      cur.state = 'paused';
      cur.speedMbPerSec = 0;
    } else {
      cur.state = 'error';
      cur.speedMbPerSec = 0;
      cur.error = stderrTail.trim().split('\n').pop() || `下载中断 (code ${code})`;
    }
  });

  proc.on('error', (err) => {
    const cur = activeDownloads.get(id);
    if (!cur || cur.proc !== proc) return;
    cur.state = 'error';
    cur.error = err.message;
  });

  return { ok: true, mirrorLabel: mirror.label };
}

// Pause download while keeping deterministic .part files intact for instant HTTP Range resume.
export function cancelLocalModelDownload(id: string): { ok: boolean } {
  const cur = activeDownloads.get(id);
  if (cur) {
    cur.state = 'paused';
    try {
      cur.proc.kill('SIGTERM');
    } catch {
      // Ignore already-exited process.
    }
  }
  return { ok: true };
}

// Safely remove ONLY model weight files/directories (never deletes .venv or server.py).
export async function deleteLocalModel(id: string): Promise<{ ok: boolean; error?: string }> {
  const spec = MODEL_SPECS.find((m) => m.id === id);
  if (!spec || !spec.deletable) {
    return { ok: false, error: '该模型不可删除' };
  }
  const allowedRoots = [path.resolve(DESKDIVE_DIR), path.resolve(DEXTER_MODEL_DIR)];
  const resolved = path.resolve(spec.localPath);
  const insideAllowed = allowedRoots.some((root) => resolved === root || resolved.startsWith(root + path.sep));
  if (!insideAllowed) {
    return { ok: false, error: '拒绝删除允许目录外的路径' };
  }

  cancelLocalModelDownload(id);
  activeDownloads.delete(id);
  if (id === BUILTIN_LOCAL_VLM_MODEL_ID) {
    stopLocalVlmServer();
  }

  try {
    if (spec.weightSubpaths && spec.weightSubpaths.length > 0) {
      for (const sub of spec.weightSubpaths) {
        const subPath = path.join(resolved, sub);
        if (existsSync(subPath)) {
          await rm(subPath, { recursive: true, force: true });
        }
      }
    } else if (existsSync(resolved)) {
      await rm(resolved, { recursive: true, force: true });
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '删除失败' };
  }
}

// Built-in zero-Ollama MLX-VLM server lifecycle (127.0.0.1:8086).
const localVlmState: {
  proc: ChildProcess | null;
  starting: boolean;
  lastError?: string;
} = {
  proc: null,
  starting: false,
};

function resolveLocalVlmScript(): string | null {
  if (existsSync(BUILTIN_LOCAL_VLM_SCRIPT_REPO)) {
    try {
      mkdirSync(path.dirname(BUILTIN_LOCAL_VLM_SCRIPT_USER), { recursive: true });
      copyFileSync(BUILTIN_LOCAL_VLM_SCRIPT_REPO, BUILTIN_LOCAL_VLM_SCRIPT_USER);
      return BUILTIN_LOCAL_VLM_SCRIPT_USER;
    } catch {
      return BUILTIN_LOCAL_VLM_SCRIPT_REPO;
    }
  }
  if (existsSync(BUILTIN_LOCAL_VLM_SCRIPT_USER)) {
    return BUILTIN_LOCAL_VLM_SCRIPT_USER;
  }
  return null;
}

export async function getLocalVlmStatus(): Promise<{
  installed: boolean;
  running: boolean;
  starting: boolean;
  runtimeReady: boolean;
  error?: string;
}> {
  const spec = MODEL_SPECS.find((m) => m.id === BUILTIN_LOCAL_VLM_MODEL_ID)!;
  const [bytes, running, hasParts] = await Promise.all([
    getSpecWeightBytes(spec),
    isHealthy(`${BUILTIN_LOCAL_VLM_BASE_URL}/v1/models`),
    hasPartFiles(spec.localPath),
  ]);
  const expectedMb = readManifestTotalMb(spec.localPath) ?? spec.expectedMb;
  const installed = !hasParts && bytes / (1024 * 1024) >= Math.max(20, expectedMb * 0.92);
  if (running) {
    localVlmState.starting = false;
    localVlmState.lastError = undefined;
  }
  return {
    installed,
    running: installed && running,
    starting: localVlmState.starting && !running,
    runtimeReady: existsSync(BUILTIN_LOCAL_VLM_VENV_PY),
    ...(localVlmState.lastError ? { error: localVlmState.lastError } : {}),
  };
}

export async function startLocalVlmServer(): Promise<{ ok: boolean; running?: boolean; starting?: boolean; error?: string }> {
  if (process.platform !== 'darwin') {
    return { ok: false, error: '内置 MLX 本地视觉模型仅支持 macOS Apple Silicon' };
  }
  const st = await getLocalVlmStatus();
  if (st.running) {
    return { ok: true, running: true };
  }
  if (!st.installed) {
    return { ok: false, error: '请先下载 Qwen2.5-VL-7B-Instruct 模型权重' };
  }
  if (!existsSync(BUILTIN_LOCAL_VLM_VENV_PY)) {
    return { ok: false, error: '本机 MLX-VLM 运行环境未就绪 (~/.config/deskdive/mlx-vlm/.venv)' };
  }
  const scriptPath = resolveLocalVlmScript();
  if (!scriptPath) {
    return { ok: false, error: '未找到内置 mlx_vlm_server.py 启动脚本' };
  }
  if (localVlmState.proc && localVlmState.starting) {
    return { ok: true, starting: true };
  }

  localVlmState.starting = true;
  localVlmState.lastError = undefined;

  const proc = spawn(
    BUILTIN_LOCAL_VLM_VENV_PY,
    [
      scriptPath,
      '--model',
      BUILTIN_LOCAL_VLM_DIR,
      '--model-id',
      'qwen2.5-vl-7b-4bit',
      '--host',
      '127.0.0.1',
      '--port',
      String(BUILTIN_LOCAL_VLM_PORT),
    ],
    {
      env: { ...process.env, HF_HUB_OFFLINE: '1', PYTHONUNBUFFERED: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  localVlmState.proc = proc;

  let errTail = '';
  proc.stderr?.on('data', (chunk: Buffer) => {
    errTail = (errTail + chunk.toString('utf8')).slice(-500);
  });
  proc.on('exit', (code) => {
    if (localVlmState.proc === proc) {
      localVlmState.proc = null;
      localVlmState.starting = false;
      if (code && code !== 0) {
        localVlmState.lastError = errTail.trim().split('\n').pop() || `本地视觉引擎退出 (code ${code})`;
      }
    }
  });
  proc.on('error', (err) => {
    if (localVlmState.proc === proc) {
      localVlmState.proc = null;
      localVlmState.starting = false;
      localVlmState.lastError = err.message;
    }
  });

  // Wait briefly (up to 4s) to catch instant startup or immediate errors; model loading finishes in background if slower.
  const deadline = Date.now() + 4_000;
  while (Date.now() < deadline) {
    if (await isHealthy(`${BUILTIN_LOCAL_VLM_BASE_URL}/v1/models`)) {
      localVlmState.starting = false;
      return { ok: true, running: true };
    }
    if (!localVlmState.proc) {
      return { ok: false, error: localVlmState.lastError || '启动本地视觉引擎失败' };
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return { ok: true, starting: true };
}

export function stopLocalVlmServer(): { ok: boolean } {
  if (localVlmState.proc) {
    try {
      localVlmState.proc.kill('SIGTERM');
    } catch {
      // Ignore already-exited process.
    }
    localVlmState.proc = null;
  }
  localVlmState.starting = false;
  return { ok: true };
}

// Wait up to waitMs for the built-in local VLM to finish booting (auto-starts if weights are installed).
export async function ensureLocalVlmReady(waitMs = 35_000): Promise<{ ok: boolean; error?: string }> {
  const st = await getLocalVlmStatus();
  if (st.running) return { ok: true };
  if (!st.installed) {
    return { ok: false, error: '内置离线视觉模型 Qwen2.5-VL-7B 尚未下载，请在「设置 → OpenSkydive」中一键下载。' };
  }
  const started = await startLocalVlmServer();
  if (!started.ok) {
    return { ok: false, error: started.error || '无法启动内置本地视觉模型' };
  }
  if (started.running) return { ok: true };
  const deadline = Date.now() + waitMs;
  while (Date.now() < deadline) {
    if (await isHealthy(`${BUILTIN_LOCAL_VLM_BASE_URL}/v1/models`)) {
      localVlmState.starting = false;
      return { ok: true };
    }
    if (!localVlmState.proc && !localVlmState.starting) {
      return { ok: false, error: localVlmState.lastError || '本地视觉引擎启动异常退出' };
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return { ok: false, error: '内置本地视觉模型加载超时，请稍后再试' };
}
