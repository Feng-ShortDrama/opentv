import { localPath } from './executables.ts';
import { readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Node-only, shared by the desktop shell, MCP detection and agent probes.
export function toolchainDirs(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform,
  home = env.HOME || env.USERPROFILE || os.homedir()) {
  const win = platform === 'win32';
  const p = win ? path.win32 : path.posix;
  const local = env.LOCALAPPDATA || p.join(home, 'AppData', 'Local');
  const data = env.XDG_DATA_HOME || p.join(home, '.local', 'share');
  const prefix = env.NPM_CONFIG_PREFIX || env.npm_config_prefix;
  const dirs = [
    env.VP_HOME && p.join(env.VP_HOME, 'bin'), env.VP_HOME, env.PNPM_HOME, prefix && (win ? prefix : p.join(prefix, 'bin')),
    ...['.local/bin', '.opencode/bin', '.claude/local', '.cursor/bin', '.antigravity/bin',
      '.npm-global/bin', '.npm-packages/bin', '.deno/bin', 'go/bin', '.pyenv/shims', '.nix-profile/bin',
    ].map(dir => p.join(home, dir)),
    p.join(env.BUN_INSTALL || p.join(home, '.bun'), 'bin'),
    p.join(env.VOLTA_HOME || p.join(home, '.volta'), 'bin'),
    p.join(env.CARGO_HOME || p.join(home, '.cargo'), 'bin'),
    p.join(env.ASDF_DATA_DIR || p.join(home, '.asdf'), 'shims'),
    p.join(env.MISE_DATA_DIR || p.join(win ? local : data, 'mise'), 'shims'),
    ...(win ? [
      p.join(env.APPDATA || p.join(home, 'AppData', 'Roaming'), 'npm'),
      p.join(env.SCOOP || p.join(home, 'scoop'), 'shims'),
      p.join(local, 'Microsoft', 'WinGet', 'Links'), p.join(local, 'pnpm'),
      p.join(local, 'Programs'), p.join(local, 'Programs', 'nodejs'),
      p.join(env.ProgramFiles || 'C:\\Program Files', 'nodejs'),
      p.join(env.ProgramData || 'C:\\ProgramData', 'chocolatey', 'bin'),
      p.join(env.ProgramFiles || 'C:\\Program Files', 'ffmpeg', 'bin'), env.NVM_SYMLINK,
    ] : [
      p.join(data, 'pnpm'), p.join(home, 'Library', 'pnpm'),
      '/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin', '/run/current-system/sw/bin',
    ]),
  ];
  function versions(root: string, suffix: string) {
    if (!localPath(root, platform)) return;
    try {
      const names = readdirSync(root).filter(name => /^v?\d+(?:\.\d+){0,2}$/.test(name));
      names.sort((a, b) => b.replace(/^v/, '').localeCompare(a.replace(/^v/, ''), 'en', { numeric: true }));
      for (const name of names) dirs.push(p.join(root, name, suffix));
    } catch { /* Optional toolchain is absent or unreadable. */ }
  }
  if (!win) versions(p.join(env.NVM_DIR || p.join(home, '.nvm'), 'versions/node'), 'bin');
  const fnmRoots = env.FNM_DIR ? [env.FNM_DIR] : win ? [p.join(local, 'fnm')]
    : [p.join(data, 'fnm'), p.join(home, 'Library/Application Support/fnm'), p.join(home, '.fnm')];
  for (const root of fnmRoots) versions(p.join(root, 'node-versions'), win ? 'installation' : 'installation/bin');
  return dirs.filter((dir): dir is string => !!dir && !!localPath(dir, platform));
}

export function searchDirs(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform, home?: string) {
  const p = platform === 'win32' ? path.win32 : path.posix;
  const dirs = (env.PATH ?? env.Path ?? '').split(p.delimiter)
    .map(dir => localPath(dir, platform))
    .filter((dir): dir is string => !!dir);
  return [...new Set([...dirs, ...toolchainDirs(env, platform, home)])];
}
