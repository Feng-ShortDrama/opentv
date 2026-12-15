#!/usr/bin/env node
/**
 * OpenTV Local MiniMax H3 Config Registrar
 *
 * Atomically upserts the `local-minimax-h3` provider into `~/.opentv/config.json`
 * (or `OPENTV_CONFIG_PATH` / `--config`) while strictly preserving all other
 * providers, API keys, and `customAgents`.
 *
 * Usage:
 *   node scripts/local-h3/register-h3.mjs \
 *     --base-url http://127.0.0.1:8188 \
 *     --engine freevideo \
 *     [--config /path/to/config.json] \
 *     [--h3c-bin /path/to/h3] \
 *     [--h3c-model-dir /path/to/MiniMax-H3] \
 *     [--json]
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const VALID_ENGINES = new Set(['freevideo', 'comfyui', 'sglang', 'h3c']);
const DEFAULT_BASE_URL = 'http://127.0.0.1:8188';
const PROVIDER_ID = 'local-minimax-h3';

function parseArgs(argv) {
  let baseUrl = '';
  let engine = 'freevideo';
  let configPath = '';
  let h3cBin = '';
  let h3cModelDir = '';
  let name = 'Local MiniMax H3 (Free)';
  let json = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--base-url' && argv[i + 1]) {
      baseUrl = argv[++i].trim();
    } else if (arg === '--engine' && argv[i + 1]) {
      engine = argv[++i].trim().toLowerCase();
    } else if (arg === '--config' && argv[i + 1]) {
      configPath = path.resolve(argv[++i]);
    } else if (arg === '--h3c-bin' && argv[i + 1]) {
      h3cBin = argv[++i].trim();
    } else if (arg === '--h3c-model-dir' && argv[i + 1]) {
      h3cModelDir = argv[++i].trim();
    } else if (arg === '--name' && argv[i + 1]) {
      name = argv[++i].trim();
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: register-h3.mjs --base-url <url> --engine <freevideo|comfyui|sglang|h3c> [--config <path>] [--h3c-bin <path>] [--h3c-model-dir <path>] [--json]',
      );
      process.exit(0);
    }
  }

  if (!VALID_ENGINES.has(engine)) {
    throw new Error(`Invalid --engine "${engine}". Expected one of: ${[...VALID_ENGINES].join(', ')}`);
  }

  if (!baseUrl) {
    if (engine === 'h3c' && h3cModelDir) {
      baseUrl = `h3c://${h3cModelDir}`;
    } else if (engine === 'sglang') {
      baseUrl = 'http://127.0.0.1:30000';
    } else {
      baseUrl = DEFAULT_BASE_URL;
    }
  }

  const resolvedConfigPath =
    configPath ||
    process.env.OPENTV_CONFIG_PATH?.trim() ||
    path.join(os.homedir(), '.opentv', 'config.json');

  return {
    baseUrl,
    engine,
    configPath: resolvedConfigPath,
    h3cBin,
    h3cModelDir,
    name: name || 'Local MiniMax H3 (Free)',
    json,
  };
}

function buildNotes({ engine, h3cBin, h3cModelDir }) {
  const parts = [`engine=${engine}`];
  if (h3cBin) parts.push(`h3cBin=${h3cBin}`);
  if (h3cModelDir) parts.push(`h3cModelDir=${h3cModelDir}`);
  return parts.join('; ');
}

function main() {
  const opts = parseArgs(process.argv.slice(2));

  let current = {};
  if (existsSync(opts.configPath)) {
    const raw = readFileSync(opts.configPath, 'utf8').trim();
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        current = parsed;
      }
    }
  }

  const existingProviders = Array.isArray(current.providers) ? [...current.providers] : [];
  const idx = existingProviders.findIndex((p) => p && typeof p === 'object' && p.id === PROVIDER_ID);
  const prev = idx >= 0 ? existingProviders[idx] : undefined;

  const updatedProvider = {
    ...(prev && typeof prev === 'object' ? prev : {}),
    id: PROVIDER_ID,
    kind: 'local-video',
    name: opts.name,
    enabled: true,
    baseUrl: opts.baseUrl,
    defaultVideoModel: prev?.defaultVideoModel || 'local/minimax-h3-fl2va',
    defaultImageModel: prev?.defaultImageModel || 'local/minimax-h3-image',
    notes: buildNotes(opts),
    updatedAt: new Date().toISOString(),
  };

  if (idx >= 0) {
    existingProviders[idx] = updatedProvider;
  } else {
    existingProviders.push(updatedProvider);
  }

  const nextConfig = {
    ...current,
    providers: existingProviders,
  };

  mkdirSync(path.dirname(opts.configPath), { recursive: true });
  const tmpPath = `${opts.configPath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(nextConfig, null, 2)}\n`, { mode: 0o600 });
  renameSync(tmpPath, opts.configPath);

  if (opts.json) {
    process.stdout.write(`${JSON.stringify({ ok: true, configPath: opts.configPath, provider: updatedProvider }, null, 2)}\n`);
  } else {
    console.log(`Registered ${updatedProvider.name} (${opts.engine}) -> ${opts.baseUrl}`);
    console.log(`Config updated: ${opts.configPath}`);
  }
}

try {
  main();
} catch (err) {
  console.error(`register-h3 failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
