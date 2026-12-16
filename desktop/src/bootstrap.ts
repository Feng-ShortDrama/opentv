import { app } from 'electron';
import { enableCompileCache } from 'node:module';
import path from 'node:path';
import { cacheDirectory } from './compile-cache.ts';

// Enable before importing the application graph. Electron waits for this
// top-level await, including registration of the pre-ready lifecycle hooks.
const directory = cacheDirectory(path.join(app.getPath('appData'), 'OpenTV'), app.getVersion());
if (directory) enableCompileCache(directory);
await import('./main.ts');
