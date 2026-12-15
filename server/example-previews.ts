import { serveStatic } from '@hono/node-server/serve-static';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Hono } from 'hono';
import { hostedApiPrefix } from '../shared/api-prefix.ts';
import { REPO_ROOT } from './paths.ts';

const samples = [
  ['short-drama-neon-rain', 'final-1797276721489.mp4'],
  ['comic-drama-cyber-changan', 'final-1797277420113.mp4'],
] as const;

// Only literal routes and bundled files. No project, path or filename from a request.
export function registerExamplePreviews(app: Hono, root = path.join(REPO_ROOT, 'examples')) {
  for (const [id, video] of samples) {
    const files = { 'poster.png': 'thumb-2.png', 'preview.mp4': 'assets/videos/' + video };
    for (const [name, file] of Object.entries(files)) {
      const filename = path.resolve(root, id, file);
      const serve = serveStatic({ path: filename });
      app.get(`${hostedApiPrefix}/examples/${id}/${name}`, async (c, next) => {
        // Refuse symlinks in the example or its media directory, including the file itself.
        const actual = await realpath(filename).catch(() => null);
        if (!actual || actual !== path.join(await realpath(root), id, file)) return c.notFound();
        if (!(await stat(actual)).isFile()) return c.notFound();
        c.header('Accept-Ranges', 'bytes');
        return serve(c, next);
      });
    }
  }
}

export function registerProductCovers(api: Hono, dist: string) {
  const covers = [
    'ab-compare', 'cyber-changan', 'digital-lipsync', 'mecha-wasteland',
    'midnight-call', 'neon-rain', 'twist-revenge', 'xianxia-sword',
  ];
  const stills = ['project-studio', 'project-film', 'project-storyboard'];
  for (const file of [
    ...covers.map(name => `covers/${name}.jpg`),
    ...stills.map(name => `stills/${name}.webp`),
  ]) {
    api.get('/' + file, serveStatic({ path: path.join(dist, file) }));
  }
}
