// Build on the Mac packaging host only. electron-builder signs the resulting
// helper with the application. No source checkout or compiler on user devices.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const revision = '8974cc055ea9c02fcd14cc27dfda3e1027c05153';
const sha256 = 'f051698e325004971781002b9ff139fb919338829161c72fc8ebfafae9bed694';

export function useBundledEncoder(source) {
  // OpenTV's bundled LGPL FFmpeg provides OpenH264, without x264's preset/CRF options.
  const patched = source.replaceAll(/"libx264",\s*"-preset", "fast", "-crf", "18"/g, '"libopenh264", "-b:v", "8M"');
  if (patched.includes('libx264') || patched === source) throw new Error('Unexpected H3 FFmpeg adapter');
  return patched;
}

export async function stageH3() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'opentv-build-h3-'));
  const run = (bin, args) => execFileSync(bin, args, { cwd: dir, stdio: 'inherit', timeout: 300_000 });
  try {
    run('/usr/bin/curl', ['-fsS', '--retry', '3', '-o', 'source.tgz',
      'https://codeload.github.com/antirez/h3.c/tar.gz/' + revision]);
    const bytes = await readFile(path.join(dir, 'source.tgz'));
    if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error('h3.c source digest mismatch');
    run('/usr/bin/tar', ['-xzf', 'source.tgz', '--strip-components', '1']);
    const adapter = path.join(dir, 'h3_ffmpeg.c');
    await writeFile(adapter, useBundledEncoder(await readFile(adapter, 'utf8')));
    await copyFile('../scripts/local-h3/h3-compat.h', path.join(dir, 'h3-compat.h'));
    run('/usr/bin/make', ['-j2', 'h3', 'OBJCFLAGS=$(CFLAGS) -fobjc-arc -include h3-compat.h']);
    run('./h3', ['--help']);
    await mkdir('.stage/h3');
    for (const name of ['h3', 'h3_shaders.metal', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
      await copyFile(path.join(dir, name), path.join('.stage/h3', name));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
