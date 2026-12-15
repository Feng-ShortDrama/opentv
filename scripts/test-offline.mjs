import { spawnSync } from 'node:child_process';
import { globSync } from 'node:fs';
import { sep } from 'node:path';

// Live exclusions. Keep the two offline reference scenarios in CI.
const liveFiles = new Set([
  'tests/provider-live.test.ts', // Signed-in Vela and real provider requests.
]);
const liveCases = [
  '^SC-03, SC-04, SC-08, SC-09, SC-10 & SC-11:', // Invokes local Codex and agy.
  '^SC-07 live smoke & SC-12 release hygiene:', // Paid AtlasCloud upscale.
];

const agents = process.argv.includes('--agents');
const files = globSync('tests/**/*.test.ts')
  .map(file => file.split(sep).join('/'))
  .filter(file => !liveFiles.has(file) && file.startsWith('tests/agent-models/') === agents)
  .sort();

if (!files.length) throw new Error('No offline tests found');
console.log(`Running ${files.length} test files:\n${files.join('\n')}`);
const result = spawnSync(process.execPath, [
  '--experimental-strip-types', '--test',
  '--test-skip-pattern=' + liveCases.join('|'),
  ...files,
], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
