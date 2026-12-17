import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

const workflow = (name: string) => parse(readFileSync('.github/workflows/' + name + '.yml', 'utf8'));
const ci = workflow('ci');
const windows = workflow('windows-tests');
type Step = { name?: string; uses?: string; run?: string; if?: string };

test('Windows preserves server and desktop diagnostics and offline TAP even on failure', () => {
  const steps = windows.jobs.windows.steps;
  const upload = steps.find((s: Step) => s.uses?.startsWith('actions/upload-artifact@'));
  assert.equal(upload?.if, 'failure()');
  assert.equal(upload.with.path, '${{ runner.temp }}/test-results/');
  const agents = steps.find((s: Step) => s.name?.startsWith('Offline agents'));
  assert.equal(agents.env.OPENTV_TEST_ARTIFACTS + '/', upload.with.path);
  for (const prefix of ['Desktop update', 'Desktop tool', 'Desktop startup', 'Server paths']) {
    const step = steps.find((s: Step) => s.name?.startsWith(prefix));
    assert.match(step.run, /test-results/);
    assert.match(step.run, /--test-reporter=tap|Tee-Object/);
  }
});

test('native LCOV covers server and desktop code without a threshold and release checks retain live suites', () => {
  const steps = ci.jobs.core.steps;
  const coverage = steps.find((s: Step) => s.run?.includes('--experimental-test-coverage'));
  assert.ok(coverage);
  for (const pattern of ['server/**/*.ts', 'desktop/src/**/*.ts', '--test-reporter=lcov']) {
    assert.ok(coverage.run.includes(pattern));
  }
  assert.doesNotMatch(coverage.run, /--test-coverage-(lines|functions|branches)/);
  assert.ok(steps.some((s: Step & { with?: { path?: string } }) =>
    s.uses?.startsWith('actions/upload-artifact@') && s.with?.path?.endsWith('coverage.info')));
  const verify = readFileSync('scripts/verify-all.ts', 'utf8');
  assert.match(verify, /'test:tools'/);
  assert.match(verify, /\['test'\].*live/);
  assert.doesNotMatch(readFileSync('docs/TEST_CASES.md', 'utf8'), /16\/16/);
});
