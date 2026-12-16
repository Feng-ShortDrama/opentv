import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkBudgets } from '../scripts/budgets.cjs';

export async function checkLoopbackConnections(page) {
  // Hold more than Chromium's default HTTP/1.1 pool while making an API call.
  const status = await page.evaluate(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const { signal } = controller;
    try {
      const streams = await Promise.all(Array.from({ length: 8 }, async () => {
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
  });
  assert.equal(status, 200);
}

export async function sampleMemory({ app, runtime }, label) {
  const rendererKiB = await app.evaluate(({ app }) => app.getAppMetrics()
    .filter(metric => metric.type === 'Tab')
    .reduce((sum, metric) => sum + metric.memory.workingSetSize, 0));
  const status = readFileSync('/proc/' + runtime.pid + '/status', 'utf8');
  const sidecarKiB = Number(status.match(/^VmRSS:\s+(\d+)/m)?.[1]);
  const sidecar = label.endsWith('-canvas') ? 'canvasSidecarMiB' : 'sidecarMiB';
  checkBudgets(label, { [sidecar]: Math.ceil(sidecarKiB / 1024), rendererMiB: Math.ceil(rendererKiB / 1024) });
}
