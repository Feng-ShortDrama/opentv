import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkBudgets } from '../scripts/budgets.cjs';

// The public 0.1.2 installer predates layout.json and the larger Chromium pool.
// Candidate rehearsals always exercise the full contract, even at the same version.
export function packagedChecks(version, publicVersion) {
  return version === '0.1.2' && publicVersion === version
    ? { streams: 1, layout: false }
    : { streams: 8, layout: true };
}

export async function checkLoopbackConnections(page, streams = 8) {
  const status = await page.evaluate(async count => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const { signal } = controller;
    try {
      const streams = await Promise.all(Array.from({ length: count }, async () => {
        const response = await fetch('/api/events', { signal });
        if (!response.ok || !response.body) throw new Error('Expected an event stream');
        const reader = response.body.getReader();
        if ((await reader.read()).done) throw new Error('Stream ended early');
        return reader;
      }));
      const health = await fetch('/api/health?media=0', { signal });
      await Promise.all(streams.map(reader => reader.cancel()));
      return health.status;
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }, streams);
  assert.equal(status, 200);
}

function rssKiB(pid) {
  const status = readFileSync('/proc/' + pid + '/status', 'utf8');
  return Number(status.match(/^VmRSS:\s+(\d+)/m)?.[1]);
}

export async function sampleMemory({ page, runtime }, label) {
  // Installed builds disable the Node inspector. Query Chromium for this
  // browser's renderer PIDs and use the same Linux RSS counter for both roles.
  const session = await page.context().browser().newBrowserCDPSession();
  try {
    const { processInfo } = await session.send('SystemInfo.getProcessInfo');
    const rendererKiB = processInfo.filter(p => p.type === 'renderer')
      .reduce((sum, p) => sum + rssKiB(p.id), 0);
    const sidecar = label.endsWith('-canvas') ? 'canvasSidecarMiB' : 'sidecarMiB';
    checkBudgets(label, { [sidecar]: Math.ceil(rssKiB(runtime.pid) / 1024), rendererMiB: Math.ceil(rendererKiB / 1024) });
  } finally {
    await session.detach();
  }
}
