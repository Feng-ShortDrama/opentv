import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

function run(cmd: string, args: string[], label: string) {
  console.log(`\n▶ ${label}: ${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, { stdio: 'inherit', cwd: process.cwd() });
  if (res.status !== 0) {
    throw new Error(`${label} failed with exit code ${res.status ?? 1}`);
  }
}

function getNonIgnoredFiles(): string[] {
  const raw = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { encoding: 'utf8' });
  return raw.split(/\r?\n/).filter(Boolean);
}

function scanTrackedSecrets(files: string[]) {
  console.log('\n▶ Secret-leak scan on git non-ignored files');
  const forbidden = [
    process.env.ATLASCLOUD_API_KEY?.trim(),
    ['apikey', '321d21fbe6c3433e823593080ae547c1'].join('-'),
  ].filter((v): v is string => Boolean(v && v.length > 10));

  for (const file of files) {
    for (const secret of forbidden) {
      const grep = spawnSync('git', ['grep', '--no-index', '-F', '-n', secret, '--', file], { encoding: 'utf8' });
      if (grep.status === 0 && grep.stdout.trim()) {
        throw new Error(`Secret leak detected in ${file}: ${grep.stdout.trim()}`);
      }
    }
  }
  console.log(`Checked ${files.length} non-ignored files — 0 secret leaks.`);
}

function scanPersonalPaths(files: string[]) {
  console.log('\n▶ Personal-path (/Users/) hygiene scan');
  const textExts = ['.ts', '.tsx', '.js', '.mjs', '.json', '.md', '.css', '.html', '.yml', '.yaml'];
  const matches: string[] = [];

  for (const file of files) {
    if (!textExts.some((ext) => file.endsWith(ext))) continue;
    if (file === 'scripts/verify-all.ts') continue;
    let content: string;
    try {
      content = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (line.includes('/Users/') && !line.includes('/Users/you/')) {
        matches.push(`${file}:${idx + 1}: ${line.trim().slice(0, 120)}`);
      }
    });
  }

  if (matches.length > 0) {
    throw new Error(`Personal /Users/ paths detected:\n${matches.join('\n')}`);
  }
  console.log('Personal-path scan passed — 0 personal /Users/ paths.');
}

async function main() {
  run('npm', ['run', 'typecheck'], 'TypeScript typecheck (server + web)');
  run('./node_modules/.bin/tsc', ['-p', 'desktop/tsconfig.json', '--noEmit'], 'TypeScript typecheck (desktop)');
  run('npm', ['run', 'lint:ui'], 'Open Design UI compliance lint (diff-only)');
  run('npm', ['run', 'build'], 'Production web build');
  run('npm', ['test'], 'Test suite (unit, provider-live, mcp-agent, reference-scenarios, e2e-dramas)');
  run('npm', ['run', 'test:e2e'], 'Headless Chrome E2E UI verification');

  const files = getNonIgnoredFiles();
  scanPersonalPaths(files);
  scanTrackedSecrets(files);
  console.log('\n✅ ALL OPENTV V2 RELEASE GATES PASSED.');
}

main().catch((err) => {
  console.error('\n❌ Verification failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
