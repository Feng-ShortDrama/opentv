import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import type {
  AssetItem,
  CanvasDocument,
  ProjectMetadata,
} from '../../shared/types.ts';
import {
  buildAssetUrl,
  ProjectStore,
  readJsonFile,
  sanitizeFilename,
  writeJsonAtomic,
} from './store.ts';
import {
  assetIndexDocument,
  parseProjectFile,
  PROJECT_SCHEMA_VERSION,
  readProjectFile,
} from './schema.ts';

const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024; // 512 MB

function isSafeArchiveRelativePath(rel: string): boolean {
  if (!rel || rel.includes('\0') || rel.includes('\\') || path.isAbsolute(rel)) {
    return false;
  }
  const parts = rel.split('/');
  return parts.every((part) => part !== '' && part !== '.' && part !== '..');
}

// Tool summaries can contain truncated, stringified JSON. Scrub strings as
// well as structured fields, without treating API URLs as filesystem paths.
function archiveJson(value: unknown, projectRoot: string): string {
  const roots = [projectRoot, os.homedir()]
    .filter((dir) => dir !== path.parse(dir).root)
    .flatMap((dir) => dir.includes('\\') ? [dir, JSON.stringify(dir).slice(1, -1)] : [dir]);
  return JSON.stringify(value, (key, field) => {
    if (key === 'rootDir') return undefined;
    if (typeof field !== 'string') return field;
    if (/^(?:\/api\/|https?:\/\/)\S*$/i.test(field)) return field;
    if (/(?:path|dir|file|url)$/i.test(key) && path.win32.isAbsolute(field)) return '[local]';

    let text = field;
    for (const root of roots) text = text.replaceAll(root, '[local]');
    // Also cover stale paths from another machine, external imports and
    // diagnostics, including Windows paths in a project exported on Unix.
    return text.replace(
      /(^|[\s"'(=:\x60])(?:file:\/\/|[a-z]:[\\/]|\\\\|\/(?!api\/|\/)(?=[^/\s"']+\/))[^\s"'<>\x60]*/gi,
      '$1[local]',
    );
  }, 2);
}

async function addDirectoryToZip(
  zipFolder: JSZip,
  projectRoot: string,
  relPrefix: string,
  canvasFiles?: Set<string>,
): Promise<void> {
  const absDir = path.join(projectRoot, relPrefix);
  if (!existsSync(absDir)) return;
  const entries = await readdir(absDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') {
      continue;
    }
    const full = path.join(absDir, entry.name);
    const rel = `${relPrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      await addDirectoryToZip(zipFolder, projectRoot, rel, canvasFiles);
    } else if (entry.isFile()) {
      if (rel.startsWith('assets/')) {
        zipFolder.file(rel, await readFile(full));
      } else if (canvasFiles && (rel.endsWith('.canvas.json') || canvasFiles.has(rel))) {
        const canvas = await readProjectFile('canvas', full);
        zipFolder.file(rel, archiveJson(canvas, projectRoot));
      } else if (rel.endsWith('.json')) {
        const doc = await readJsonFile(full);
        zipFolder.file(rel, archiveJson(doc, projectRoot));
      }
    }
  }
}

export async function exportProjectZip(
  store: ProjectStore,
  projectId: string,
): Promise<{ buffer: Buffer; filename: string }> {
  const project = await store.getProject(projectId);
  const slug = sanitizeFilename(project.name || project.id)
    .toLowerCase()
    .replace(/\s+/g, '-')
    .slice(0, 48) || project.id;

  const zip = new JSZip();
  const rootFolder = zip.folder(slug)!;

  rootFolder.file('project.json', archiveJson(project, project.rootDir));

  const assetsIndexPath = path.join(project.rootDir, 'assets-index.json');
  if (existsSync(assetsIndexPath)) {
    const index = await store.readAssetIndex(project.rootDir);
    rootFolder.file('assets-index.json', archiveJson(assetIndexDocument(index), project.rootDir));
  }

  await addDirectoryToZip(
    rootFolder,
    project.rootDir,
    'canvases',
    new Set(project.canvases?.map((ref) => ref.file)),
  );
  await addDirectoryToZip(rootFolder, project.rootDir, 'assets');
  await addDirectoryToZip(rootFolder, project.rootDir, 'sessions');

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    buffer,
    filename: `${slug}.opentv.zip`,
  };
}

export async function importProjectZip(
  store: ProjectStore,
  zipBuffer: Buffer,
  opts: { name?: string } = {},
): Promise<{ project: ProjectMetadata; canvas: CanvasDocument }> {
  if (!zipBuffer || zipBuffer.length === 0) {
    throw new Error('Archive buffer is empty');
  }
  if (zipBuffer.length > MAX_ARCHIVE_BYTES) {
    throw new Error('Archive exceeds maximum allowed size');
  }

  const zip = await JSZip.loadAsync(zipBuffer);
  const rawEntries = Object.entries(zip.files).filter(([name, entry]) => {
    if (entry.dir) return false;
    const parts = name.split('/');
    if (parts.some((p) => p === '__MACOSX' || p === '.DS_Store')) return false;
    return true;
  });

  if (rawEntries.length === 0) {
    throw new Error('Invalid OpenTV archive: no files found');
  }

  let prefix = '';
  const hasRootProjectJson = rawEntries.some(([name]) => name === 'project.json');
  if (!hasRootProjectJson) {
    const firstDirs = new Set(rawEntries.map(([name]) => name.split('/')[0]));
    if (firstDirs.size !== 1) {
      throw new Error('Invalid OpenTV archive: missing project.json');
    }
    const candidatePrefix = `${[...firstDirs][0]}/`;
    const hasNestedProjectJson = rawEntries.some(
      ([name]) => name === `${candidatePrefix}project.json`,
    );
    if (!hasNestedProjectJson) {
      throw new Error('Invalid OpenTV archive: missing project.json');
    }
    prefix = candidatePrefix;
  }

  const fileMap = new Map<string, Buffer>();
  for (const [rawName, entry] of rawEntries) {
    const relName = prefix ? rawName.slice(prefix.length) : rawName;
    if (!isSafeArchiveRelativePath(relName)) {
      throw new Error(`Unsafe path in archive: ${rawName}`);
    }
    const data = await entry.async('nodebuffer');
    fileMap.set(relName, data);
  }

  const projectJsonBuf = fileMap.get('project.json');
  if (!projectJsonBuf) {
    throw new Error('Invalid OpenTV archive: missing project.json');
  }

  // Validate the entire archive before creating or writing the destination.
  const parsedMeta = parseProjectFile('project', projectJsonBuf.toString('utf8'));
  const assetsIndexBuf = fileMap.get('assets-index.json');
  const parsedIndex = assetsIndexBuf
    ? parseProjectFile('assets', assetsIndexBuf.toString('utf8'))
    : undefined;
  const canvasFiles = new Set(parsedMeta.canvases?.map((ref) => ref.file));
  const canvases = new Map<string, CanvasDocument>();
  for (const [name, data] of fileMap) {
    if (name.startsWith('canvases/') && (name.endsWith('.canvas.json') || canvasFiles.has(name))) {
      canvases.set(name, parseProjectFile('canvas', data.toString('utf8')));
    }
  }
  await store.ensureRoot();

  const existingCollision = parsedMeta.id
    ? existsSync(path.join(store.projectsRoot, parsedMeta.id))
    : true;
  const newProjectId =
    parsedMeta.id && !existingCollision
      ? parsedMeta.id
      : `proj-${randomUUID().slice(0, 8)}`;

  const destRoot = path.join(store.projectsRoot, newProjectId);
  await store.ensureProjectLayout(destRoot);

  const now = new Date().toISOString();

  for (const [relName, data] of fileMap.entries()) {
    if (relName === 'project.json' || relName === 'assets-index.json') {
      continue;
    }
    const targetPath = path.join(destRoot, relName);
    await mkdir(path.dirname(targetPath), { recursive: true });

    const canvasDoc = canvases.get(relName);
    if (canvasDoc) {
      canvasDoc.projectId = newProjectId;
      for (const node of canvasDoc.nodes ?? []) {
        for (const ref of node.data?.outputAssets ?? []) {
          if (ref.relativePath) {
            ref.url = buildAssetUrl(newProjectId, ref.relativePath);
          }
        }
        for (const ref of node.data?.inputAssets ?? []) {
          if (ref.relativePath) {
            ref.url = buildAssetUrl(newProjectId, ref.relativePath);
          }
        }
      }
      await writeJsonAtomic(targetPath, canvasDoc);
      continue;
    }

    await writeFile(targetPath, data);
  }

  if (parsedIndex) {
    const rewritten: Record<string, AssetItem> = {};
    for (const [key, item] of Object.entries(parsedIndex)) {
      rewritten[key] = {
        ...item,
        projectId: newProjectId,
        projectName: opts.name?.trim() || parsedMeta.name,
        url: buildAssetUrl(newProjectId, item.relativePath || key),
      };
    }
    await writeJsonAtomic(path.join(destRoot, 'assets-index.json'), assetIndexDocument(rewritten));
  }

  const importedMeta: ProjectMetadata = {
    ...parsedMeta,
    id: newProjectId,
    name: opts.name?.trim() || parsedMeta.name || '导入的项目',
    rootDir: destRoot,
    linkedExternal: false,
    updatedAt: now,
  };

  if (!importedMeta.canvases || importedMeta.canvases.length === 0) {
    const fallbackCanvas: CanvasDocument = {
      schemaVersion: PROJECT_SCHEMA_VERSION,
      id: 'canvas-1',
      projectId: newProjectId,
      name: '画布 1',
      nodes: [],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: now,
      updatedAt: now,
    };
    await writeJsonAtomic(
      path.join(destRoot, 'canvases/canvas-1.canvas.json'),
      fallbackCanvas,
    );
    importedMeta.activeCanvasId = 'canvas-1';
    importedMeta.canvases = [
      {
        id: 'canvas-1',
        name: '画布 1',
        file: 'canvases/canvas-1.canvas.json',
        order: 0,
        nodeCount: 0,
        updatedAt: now,
      },
    ];
  }

  await writeJsonAtomic(path.join(destRoot, 'project.json'), importedMeta);
  const canvas = await store.getCanvas(newProjectId, importedMeta.activeCanvasId);
  const info = await stat(path.join(destRoot, 'project.json'));
  if (!info.isFile()) {
    throw new Error('Failed to finalize imported project');
  }
  return { project: importedMeta, canvas };
}
