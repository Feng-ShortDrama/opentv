import { existsSync } from 'node:fs';
import http from 'node:http';
import { homedir } from 'node:os';
import path from 'node:path';

export interface AmphionLiveStatus {
  amphionLiveReady: boolean;
  amphionLiveWsUrl: string;
  amphionLiveCached: boolean;
  amphionLiveModel: string;
}

const AMPHION_HOST = '127.0.0.1';
const AMPHION_PORT = 8769;
const AMPHION_LOOPBACK_WS = `ws://${AMPHION_HOST}:${AMPHION_PORT}/ws/amphionlive`;
const AMPHION_MODEL_NAME = 'AmphionLive-1.0-9B-MLX';

export const AMPHION_LIVE_MODEL_ID = 'amphionlive-9b';
export const AMPHION_LIVE_MODEL_DIR = path.join(homedir(), '.cache', 'amphionlive-mlx', 'mlx-v4.3-9b');

export const AMPHION_LIVE_MODEL_SPEC = {
  id: AMPHION_LIVE_MODEL_ID,
  name: 'AmphionLive-1.0-9B',
  nameEn: 'AmphionLive-1.0-9B',
  role: 'Full-duplex speak-while-acting speech model (Apple Silicon MLX 4-bit, with barge-in)',
  roleEn: 'Full-duplex speak-while-acting speech model (Apple Silicon MLX 4-bit, with barge-in)',
  tier: 'optional' as const,
  format: 'MLX 4-bit',
  expectedMb: 7580,
  localPath: AMPHION_LIVE_MODEL_DIR,
  healthUrl: `http://${AMPHION_HOST}:${AMPHION_PORT}/healthz`,
  deletable: true,
  hfRepo: 'AmphionLive/AmphionLive-1.0-9B-MLX-4bit',
};

export function hasCachedAmphionLiveWeights(): boolean {
  return existsSync(path.join(AMPHION_LIVE_MODEL_DIR, 'duplex_heads.safetensors'));
}

function checkLoopbackHealthz(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(
      { host: AMPHION_HOST, port: AMPHION_PORT, path: '/healthz', timeout: 250 },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          resolve(false);
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(body) as { ok?: boolean };
            resolve(Boolean(parsed?.ok));
          } catch {
            // fail-open: invalid healthz JSON means AmphionLive is not ready.
            resolve(false);
          }
        });
      },
    );
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

export async function probeAmphionLiveStatus(): Promise<AmphionLiveStatus> {
  const cached = hasCachedAmphionLiveWeights();
  const ready = await checkLoopbackHealthz();
  return {
    amphionLiveReady: ready,
    amphionLiveWsUrl: AMPHION_LOOPBACK_WS,
    amphionLiveCached: cached,
    amphionLiveModel: AMPHION_MODEL_NAME,
  };
}
