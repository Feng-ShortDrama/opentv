import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import type {
  AssetItem,
  CanvasDocument,
  ProjectMetadata,
} from '../../shared/types.ts';
import { storedAssetIndex, storedCanvas } from './asset-paths.ts';
import {
  ProjectStore,
  sanitizeFilename,
  writeJsonAtomic,
} from './store.ts';

const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024; // 512 MB

function isSafeArchiveRelativePath(rel: string): boolean {
  if (!rel || rel.includes('\0') || rel.includes('\\') || path.isAbsolute(rel)) {
    return false;
  }
  const parts = rel.split('/');
  return parts.every((part) => part !== '' && part !== '.' && part !== '..');
}

function parseCanvas(data: Buffer): CanvasDocument | undefined {
  try {
    const doc = JSON.parse(data.toString('utf8'));
    return Array.isArray(doc?.nodes) ? doc : undefined;
  } catch {
    // Preserve unrelated files in the canvases directory verbatim.
    return undefined;
  }
}

async function addDirectoryToZip(
  zipFolder: JSZip,
  absDir: string,
  relPrefix: string,
): Promise<void> {
  if (!existsSync(absDir)) return;
  const entries = await readdir(absDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') {
      continue;
    }
    const full = path.join(absDir, entry.name);
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      await addDirectoryToZip(zipFolder, full, rel);
    } else if (entry.isFile()) {
      const content = await readFile(full);
      if (rel.startsWith('canvases/') && rel.endsWith('.json')) {
        const doc = parseCanvas(content);
        if (doc) {
          zipFolder.file(rel, JSON.stringify(storedCanvas(doc), null, 2));
          continue;
        }
      }
      zipFolder.file(rel, content);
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

  rootFolder.file('project.json', JSON.stringify(project, null, 2));

  const assetsIndexPath = path.join(project.rootDir, 'assets-index.json');
  if (existsSync(assetsIndexPath)) {
    const contents = await readFile(assetsIndexPath, 'utf8');
    try {
      const index = storedAssetIndex(JSON.parse(contents));
      rootFolder.file('assets-index.json', JSON.stringify(index, null, 2));
    } catch {
      // As on import, a malformed optional index should not block recovery of the assets.
    }
  }

  await addDirectoryToZip(rootFolder, path.join(project.rootDir, 'canvases'), 'canvases');
  await addDirectoryToZip(rootFolder, path.join(project.rootDir, 'assets'), 'assets');
  await addDirectoryToZip(rootFolder, path.join(project.rootDir, 'sessions'), 'sessions');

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

  const parsedMeta = JSON.parse(projectJsonBuf.toString('utf8')) as ProjectMetadata;
  await store.ensureRoot();

  const existingCollision = parsedMeta.id
    ? existsSync(path.join(store.projectsRoot, parsedMeta.id, 'project.json'))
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

    if (relName.startsWith('canvases/') && relName.endsWith('.json')) {
      const canvasDoc = parseCanvas(data);
      if (canvasDoc) {
        canvasDoc.projectId = newProjectId;
        await writeJsonAtomic(targetPath, storedCanvas(canvasDoc));
        continue;
      }
    }

    await writeFile(targetPath, data);
  }

  const assetsIndexBuf = fileMap.get('assets-index.json');
  if (assetsIndexBuf) {
    try {
      const parsedIndex = JSON.parse(assetsIndexBuf.toString('utf8')) as Record<
        string,
        AssetItem
      >;
      const rewritten: Record<string, AssetItem> = {};
      for (const [key, item] of Object.entries(parsedIndex)) {
        rewritten[key] = {
          ...item,
          projectId: newProjectId,
          projectName: opts.name?.trim() || parsedMeta.name,
        };
      }
      await writeJsonAtomic(path.join(destRoot, 'assets-index.json'), storedAssetIndex(rewritten));
    } catch {
      // Ignore malformed assets-index.json
    }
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
