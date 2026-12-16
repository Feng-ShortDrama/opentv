import { spawnSync } from 'node:child_process';
import { globSync, mkdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { liveCases, liveFiles } from './test-live-exclusions.mjs';

const agents = process.argv.includes('--agents');
const skipBrowserTests = process.env.OPENTV_SKIP_BROWSER_TESTS === '1';
const skipHeavy3dTests = process.env.OPENTV_SKIP_HEAVY_3D_TESTS === '1';

// A renamed live scenario must fail discovery before a paid call can run.
if (!agents) {
  const source = readFileSync('tests/reference-scenarios.test.ts', 'utf8');
  for (const pattern of liveCases) {
    if (!source.includes(pattern.slice(1))) throw new Error('Stale live exclusion: ' + pattern);
  }
}

const isAgentTest = file => file.startsWith('tests/agent-models/') ||
  file.startsWith('tests/agents/') || file === 'tests/agent-stream-ui.test.ts' || file.startsWith('tests/pi-');

const HEAVY_3D_FILES = new Set([
  'tests/director3d-recording.test.ts',
]);

// Run the slowest browser and integration suites first (longest-job-first) so
// they overlap with fast unit tests instead of becoming end-of-run stragglers.
const SLOW_TEST_ORDER = new Map([
  'tests/director3d-recording.test.ts',
  'tests/mcp-agent.test.ts',
  'tests/router-spa.test.ts',
  'tests/node-param-dock-popovers.test.ts',
  'tests/reference-scenarios.test.ts',
  'tests/lazy-chunk-recovery.test.ts',
  'tests/agent-composer-layout.test.ts',
  'tests/plane-qa-regressions.test.ts',
  'tests/agent-oneshot.test.ts',
  'tests/opend-7136-media-recovery.test.ts',
  'tests/agent-hermes.test.ts',
  'tests/tracert-tracking.test.ts',
  'tests/opend-7072-quick-connect.test.ts',
  'tests/opendesign-workspace-balance.test.ts',
  'tests/seo-brand.test.ts',
  'tests/agent-models/account-text.test.ts',
].map((file, index) => [file, index]));

const BROWSER_TEST_PATTERN = /puppeteer|CHROME_PATH|web\/dist|WEB_DIST|'web',\s*'dist'/;
const browserTestCache = new Map();
function isBrowserTest(file) {
  if (!browserTestCache.has(file)) {
    browserTestCache.set(file, BROWSER_TEST_PATTERN.test(readFileSync(file, 'utf8')));
  }
  return browserTestCache.get(file);
}

const files = globSync('tests/**/*.test.ts')
  .map(file => file.split(sep).join('/'))
  .filter(file => !liveFiles.has(file) && isAgentTest(file) === agents)
  .filter(file => !(skipBrowserTests && isBrowserTest(file)))
  .filter(file => !(skipHeavy3dTests && HEAVY_3D_FILES.has(file)))
  .sort((a, b) => {
    const rankA = SLOW_TEST_ORDER.get(a) ?? (isBrowserTest(a) ? 100 : 200);
    const rankB = SLOW_TEST_ORDER.get(b) ?? (isBrowserTest(b) ? 100 : 200);
    return rankA - rankB || a.localeCompare(b);
  });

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
const testConcurrency = Number(process.env.OPENTV_TEST_CONCURRENCY || 0);
const concurrencyArgs = Number.isFinite(testConcurrency) && testConcurrency > 0
  ? [`--test-concurrency=${Math.floor(testConcurrency)}`]
  : [];

const result = spawnSync(process.execPath, [
  '--experimental-strip-types', '--test',
  '--test-force-exit',
  `--test-timeout=${Number.isFinite(testTimeoutMs) && testTimeoutMs > 0 ? Math.floor(testTimeoutMs) : 240_000}`,
  ...concurrencyArgs,
  '--test-skip-pattern=' + liveCases.join('|'),
  ...diagnostics, ...files,
], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
