import { spawnSync } from 'node:child_process';
import { globSync, mkdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { liveCases, liveFiles } from './test-live-exclusions.mjs';

const agents = process.argv.includes('--agents');
// A renamed live scenario must fail discovery before a paid call can run.
if (!agents) {
  const source = readFileSync('tests/reference-scenarios.test.ts', 'utf8');
  for (const pattern of liveCases) {
    if (!source.includes(pattern.slice(1))) throw new Error('Stale live exclusion: ' + pattern);
  }
}

const isAgentTest = file => file.startsWith('tests/agent-models/') ||
  file.startsWith('tests/agents/') || file === 'tests/agent-stream-ui.test.ts' || file.startsWith('tests/pi-');

const files = globSync('tests/**/*.test.ts')
  .map(file => file.split(sep).join('/'))
  .filter(file => !liveFiles.has(file) && isAgentTest(file) === agents)
  .sort();

if (!files.length) throw new Error('No offline tests found');
console.log(`Running ${files.length} test files:\n${files.join('\n')}`);
const diagnostics = [];
const dir = process.env.OPENTV_TEST_ARTIFACTS;
if (dir) {
  mkdirSync(dir, { recursive: true });
  diagnostics.push('--test-reporter=spec', '--test-reporter-destination=stdout',
    '--test-reporter=tap', '--test-reporter-destination=' + join(dir, 'tests.tap'));
  if (process.env.CHROME_PATH) diagnostics.push('--import=./scripts/test-browser-diagnostics.mjs');
}

const testTimeoutMs = Number(process.env.OPENTV_TEST_FILE_TIMEOUT_MS || 240_000);
const result = spawnSync(process.execPath, [
  '--experimental-strip-types', '--test',
  '--test-force-exit',
  `--test-timeout=${Number.isFinite(testTimeoutMs) && testTimeoutMs > 0 ? Math.floor(testTimeoutMs) : 240_000}`,
  '--test-skip-pattern=' + liveCases.join('|'),
  ...diagnostics, ...files,
], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
