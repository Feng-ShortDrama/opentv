import { resolve } from 'node:path';
import { esmExternalRequirePlugin } from 'rolldown/plugins';
import { defineConfig, normalizePath } from 'vite';

const peers = [/^react(?:-dom|-router)?(?:\/|$)/, /^@opendesignai\/(?:shell-sdk|contracts)(?:\/|$)/];
const storeReact = (id: string, importer?: string) =>
  id === 'react' && !!importer && normalizePath(importer).includes('/use-sync-external-store/cjs/');

export default defineConfig({
  base: './',
  publicDir: false,
  define: { __OPENTV_MOUNTED__: 'true', 'process.env.NODE_ENV': JSON.stringify('production') },
  resolve: {
    alias: {
      '@shared': resolve(import.meta.dirname, '../../shared'),
      '@': resolve(import.meta.dirname, '../../web/src'),
    },
  },
  plugins: [
    {
      name: 'opentv:store-react-peer',
      enforce: 'pre',
      resolveId(id, importer) {
        if (storeReact(id, importer)) return resolve(import.meta.dirname, 'build/react-peer.js');
      },
    },
    esmExternalRequirePlugin({ external: peers }),
    {
      name: 'opentv:literal-imports',
      enforce: 'post',
      generateBundle(_, bundle) {
        // The CLI accepts only string literals. Normalize Rolldown's backticks
        // for known local chunks and leave computed imports for the CLI to reject.
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== 'chunk') continue;
          for (const name of chunk.dynamicImports) {
            if (bundle[name]?.type !== 'chunk') continue;
            chunk.code = chunk.code.replaceAll('import(`./' + name + '`)', `import(${JSON.stringify('./' + name)})`);
          }
        }
      },
    },
  ],
  build: {
    lib: { entry: 'src/App.tsx', formats: ['es'], fileName: 'App', cssFileName: 'opentv' },
    rolldownOptions: {
      output: { minify: { codegen: { legalComments: 'inline' } }, assetFileNames: '[name]-[hash][extname]' },
      external: (id, importer) => peers.some((peer) => peer.test(id)) && !storeReact(id, importer),
    },
  },
});
