import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import type {
  AgentSession,
  AssetItem,
  AssetRef,
  CanvasDocument,
  MissingArchiveAsset,
  ProjectMetadata,
} from '../../shared/types.ts';
import { isExternalAssetUrl, isSafeRelativeAssetPath } from '../../shared/asset-urls.ts';
import { PORTABLE_SESSIONS, RUNTIME_SESSIONS, SESSION_DIRECTORIES } from './session-files.ts';
import { storedAsset, storedAssetIndex, storedCanvas } from './asset-paths.ts';
import {
  ProjectStore,
  readJsonFile,
  sanitizeFilename,
  writeJsonAtomic,
} from './store.ts';
import {
  assetIndexDocument,
  MalformedProjectFileError,
  parseProjectFile,
  PROJECT_SCHEMA_VERSION,
  readProjectFile,
} from './schema.ts';

export const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024; // 512 MB

function isSafeArchiveRelativePath(rel: string): boolean {
  if (!rel || rel.includes('\0') || rel.includes('\\') || path.isAbsolute(rel)) {
    return false;
  }
  const parts = rel.split('/');
  return parts.every((part) => part !== '' && part !== '.' && part !== '..');
}

function sessionDocument(data: Buffer, newProjectId?: string): AgentSession | undefined {
  let session: AgentSession;
  try {
    session = JSON.parse(data.toString('utf8'));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    // A corrupt session cannot be safely normalized or redacted.
    return undefined;
  }
  if (!session || typeof session !== 'object' || Array.isArray(session)) return undefined;
  delete session.billing;
  delete session.turnError;
  delete session.localDraft;
  delete session.textTarget;
  for (const message of Array.isArray(session.messages) ? session.messages : []) {
    if (Array.isArray(message?.attachments)) {
      message.attachments = message.attachments.map((asset) => storedAsset(asset, session.projectId));
    }
  }
  if (newProjectId) session.projectId = newProjectId;
  return session;
}

// Protect web links before scanning prose. Tool summaries can be truncated
// stringified JSON, so parsing nested strings alone would miss paths.
const webLink = /(https?:\/\/[^\s"'<>，。；（）]+|\/api\/[^\s"'<>，。；（）]+)/gi;
const pathField = /(?:path|dir|file|url|cwd|src|dest|source|target|input|output|root|home)$/i;
// In prose, limit Unix paths to system roots and require a host and share
// for UNC paths. Keep spaces within directory names such as "Alice SSD".
const unixRoot = /\/(?:Users|home|Volumes|private|var|tmp|opt|etc|mnt|media|root|srv|Applications|Library|System|usr)\//;
const windowsRoot = /(?:[a-z]:[\\/]+|\\{2,4}[\w.-]+\\+(?=[^\s\\]))/;
const pathWord = /[^\s\\/"'<>()[\]{},，。；：（）【】「」、]+/.source;
const pathTail = String.raw`(?:${pathWord}(?: +${pathWord})*[\\/]+)*(?:${pathWord})?`;
const localPath = new RegExp(
  String.raw`(?<![a-z0-9_/\\])(?:file:///?|${unixRoot.source}|${windowsRoot.source})${pathTail}`,
  'giu',
);

export async function createLocalPathRedactor(projectRoot: string) {
  const aliases = new Set<string>();
  for (const dir of [projectRoot, os.homedir()]) {
    for (const root of [dir, await realpath(dir).catch(() => dir)]) {
      if (root === path.parse(root).root) continue;
      aliases.add(root);
      aliases.add(root.replaceAll('\\', '/'));
      aliases.add(JSON.stringify(root).slice(1, -1));
    }
  }
  const roots = [...aliases].map((root) =>
    new RegExp(root.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&'), process.platform === 'win32' ? 'gi' : 'g'),
  );

  return (field: string, isPathField = false) => {
    if (isPathField && !field.startsWith('/api/') &&
        (path.win32.isAbsolute(field) || /^file:\/\//i.test(field))) {
      return '[local]';
    }
    return field.split(webLink).map((part, index) => {
      if (index % 2) return part;
      part = part.replace(localPath, '[local]');
      for (const root of roots) part = part.replace(root, '[local]');
      return part;
    }).join('');
  };
}

async function archiveSerializer(projectRoot: string) {
  const redactPath = await createLocalPathRedactor(projectRoot);
  function redact(this: { kind?: string }, key: string, field: unknown) {
    if (key === 'rootDir' || key === 'videoOrders') return undefined;
    if (typeof field !== 'string') return field;
    return redactPath(field, pathField.test(key) || this.kind === 'file');
  }
  return (value: unknown) => JSON.stringify(value, redact, 2);
}

export class MissingArchiveAssetsError extends Error {
  readonly missingAssets: MissingArchiveAsset[];

  constructor(missingAssets: MissingArchiveAsset[]) {
    super('Project bundle is missing referenced files. Restore them and retry.');
    this.missingAssets = missingAssets;
  }
}

// Compare the exact canvas snapshot with ZIP entries, never the (possibly stale)
// asset index. Neither a dangling symlink nor a hidden file is packaged.
function checkCanvasAssets(
  canvas: CanvasDocument,
  hasFile: (relativePath: string) => boolean,
  missing: MissingArchiveAsset[],
  importing = false,
) {
  for (const { id, data } of canvas.nodes) {
    const paths = new Set<string>();
    const check = (path?: string) => {
      if (path && isSafeRelativeAssetPath(path) && path.startsWith('assets/') && !hasFile(path)) paths.add(path);
    };
    const checkRef = (ref: AssetRef) => {
      if (!ref.sourceProjectId && !isExternalAssetUrl(ref.url)) check(ref.relativePath);
    };
    data.inputAssets?.forEach(checkRef);
    data.outputAssets?.forEach(checkRef);
    const stage = data.stage3d;
    check(stage?.glbRelativePath);
    check(stage?.backdropImagePath);
    stage?.props?.forEach(prop => check(prop.glbRelativePath));
    stage?.cameras?.forEach(cam => {
      if (!isExternalAssetUrl(cam.lastCaptureUrl)) check(cam.lastCapturePath);
    });
    stage?.snapshots?.forEach(snap => check(snap.assetPath));
    check(data.editorTimeline?.lastRenderedAssetPath);
    data.editorTimeline?.clips?.forEach(clip => check(clip.assetPath));

    // Keep the reference and index so Locate original can restore the file.
    // A missing historical take alone does not invalidate the current result.
    if (importing && paths.size && data.status === 'completed') data.status = 'idle';
    data.takeHistory?.forEach(take => take.outputAssets?.forEach(checkRef));
    for (const relativePath of paths) {
      missing.push({
        canvasId: canvas.id, canvasName: canvas.name, nodeId: id, nodeLabel: data.label, relativePath,
      });
    }
  }
}

async function addDirectoryToZip(
  zipFolder: JSZip,
  projectRoot: string,
  relPrefix: string,
  serialize: (value: unknown) => string,
  canvases?: { files: Set<string>; missing: MissingArchiveAsset[] },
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
      await addDirectoryToZip(zipFolder, projectRoot, rel, serialize, canvases);
    } else if (entry.isFile()) {
      if (rel.startsWith('assets/')) {
        // Open each input only as JSZip consumes it, even with thousands of clips.
        zipFolder.file(rel, Readable.from((async function* () {
          yield* createReadStream(full);
        })(), { objectMode: false }));
      } else if (canvases && (rel.endsWith('.canvas.json') || canvases.files.has(rel))) {
        const canvas = storedCanvas(await readProjectFile('canvas', full));
        checkCanvasAssets(canvas, name => !!zipFolder.file(name), canvases.missing);
        zipFolder.file(rel, serialize(canvas));
      } else if (rel.startsWith('sessions/') && rel.endsWith('.json')) {
        const session = sessionDocument(await readFile(full));
        if (session !== undefined) zipFolder.file(rel, serialize(session));
      } else if (rel.endsWith('.json')) {
        zipFolder.file(rel, serialize(await readJsonFile(full)));
      }
    }
  }
}

// These two editable workflow records share a parent directory with legacy chats.
// Never walk sessions/ for a shared bundle or follow a link into another project.
async function addWorkflowRecords(
  zip: JSZip, project: ProjectMetadata, serialize: (value: unknown) => string,
) {
  const root = await realpath(project.rootDir);
  const privateFields = new Set(['messages', 'accountOwner', 'queuedMessages', 'localDraft', 'billing', 'turnError', 'textTarget']);
  for (const rel of ['sessions/adapt/snapshot.json', 'sessions/remake/remake.json']) {
    const file = path.join(root, rel);
    if (await realpath(file).catch(() => null) !== file || !(await stat(file)).isFile()) continue;
    const raw = await readFile(file, 'utf8');
    let record;
    try {
      record = JSON.parse(raw, (key, value) => {
        if (privateFields.has(key)) {
          throw new SyntaxError('Not a portable workflow record');
        }
        return key === 'libraryItemId' ? undefined : value;
      });
    } catch (error) {
      if (error instanceof SyntaxError) continue;
      throw error;
    }
    if (!record || !project.canvases?.some(canvas => canvas.id === record.canvasId)) continue;
    if (rel === 'sessions/adapt/snapshot.json') {
      const meta = project.adaptationMeta;
      if (!meta || record.runId !== meta.runId || record.sourceAnalysisId !== meta.sourceAnalysisId ||
          record.draft?.runId !== meta.runId || !Array.isArray(record.production?.shots)) continue;
    } else if (record.schemaVersion !== 2 || record.projectId !== project.id ||
        !Array.isArray(record.shots) || !Array.isArray(record.cast)) {
      continue;
    }
    zip.file(rel, serialize(record));
  }
}

type ArchiveMode = 'share' | 'backup-with-sessions';

async function projectArchive(store: ProjectStore, projectId: string, mode: ArchiveMode) {
  const project = await store.getProject(projectId);
  const slug =
    Array.from(
      sanitizeFilename(project.name || project.id)
        .toWellFormed()
        .toLowerCase()
        .replace(/\s+/g, '-'),
    )
      .slice(0, 48)
      .join('') || project.id;

  const zip = new JSZip();
  const rootFolder = zip.folder(slug)!;

  const serialize = await archiveSerializer(project.rootDir);
  rootFolder.file('project.json', serialize(project));

  const assetsIndexPath = path.join(project.rootDir, 'assets-index.json');
  if (existsSync(assetsIndexPath)) {
    try {
      const index = await store.readAssetIndex(project.rootDir);
      rootFolder.file('assets-index.json', serialize(assetIndexDocument(storedAssetIndex(index))));
    } catch (error) {
      // A malformed optional index can be rebuilt. Version errors must still block export.
      if (!(error instanceof MalformedProjectFileError)) throw error;
    }
  }

  await addDirectoryToZip(rootFolder, project.rootDir, 'assets', serialize);
  const missingAssets: MissingArchiveAsset[] = [];
  await addDirectoryToZip(rootFolder, project.rootDir, 'canvases', serialize, {
    files: new Set(project.canvases?.map((ref) => ref.file)),
    missing: missingAssets,
  });
  if (missingAssets.length) throw new MissingArchiveAssetsError(missingAssets);
  // Only explicit local migrations carry history. Public downloads and MCP share the safe default.
  if (mode === 'backup-with-sessions') {
    await addDirectoryToZip(rootFolder, project.rootDir, PORTABLE_SESSIONS, serialize);
    // Overlay current sessions by filename in the existing portable layout.
    // Never include other agent state or copy session JSON without redaction.
    const runtimeDir = path.join(project.rootDir, RUNTIME_SESSIONS);
    if (existsSync(runtimeDir)) {
      for (const entry of await readdir(runtimeDir, { withFileTypes: true })) {
        if (!entry.isFile() || entry.name.startsWith('.') || !entry.name.endsWith('.json')) continue;
        const session = sessionDocument(await readFile(path.join(runtimeDir, entry.name)));
        if (session && `${session.id}.json` === entry.name && Array.isArray(session.messages)) {
          rootFolder.file(`${PORTABLE_SESSIONS}/${entry.name}`, serialize(session));
        }
      }
    }
  } else {
    await addWorkflowRecords(rootFolder, project, serialize);
  }

  return { zip, filename: `${slug}.opentv.zip` };
}

const compression = { compression: 'DEFLATE', compressionOptions: { level: 6 } } as const;

export async function exportProjectZip(store: ProjectStore, projectId: string, mode: ArchiveMode = 'share') {
  const { zip, filename } = await projectArchive(store, projectId, mode);
  return { filename, buffer: await zip.generateAsync({ type: 'nodebuffer', ...compression }) };
}

export async function streamProjectZip(store: ProjectStore, projectId: string, progress: (percent: number) => void) {
  const { zip, filename } = await projectArchive(store, projectId, 'share');
  let last = 0;
  const stream = zip.generateNodeStream({ ...compression, streamFiles: true }, ({ percent }) => {
    const step = Math.min(95, Math.floor(percent / 5) * 5);
    if (step > last) {
      last = step;
      progress(step);
    }
  });
  return { filename, stream };
}

async function parseArchiveZip(zipBuffer: Buffer, onProgress?: (percent: number) => void): Promise<{
  fileMap: Map<string, Buffer>;
  parsedMeta: ProjectMetadata;
  parsedIndex: Record<string, AssetItem> | undefined;
  canvases: Map<string, CanvasDocument>;
}> {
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
  let reported = 0;
  for (const [rawName, entry] of rawEntries) {
    const relName = prefix ? rawName.slice(prefix.length) : rawName;
    if (!isSafeArchiveRelativePath(relName)) {
      throw new Error(`Unsafe path in archive: ${rawName}`);
    }
    const data = await entry.async('nodebuffer');
    fileMap.set(relName, data);
    const step = Math.floor(12 * fileMap.size / rawEntries.length) * 5;
    if (step > reported) {
      reported = step;
      onProgress?.(step);
    }
  }

  const projectJsonBuf = fileMap.get('project.json');
  if (!projectJsonBuf) {
    throw new Error('Invalid OpenTV archive: missing project.json');
  }

  // Validate the entire archive before creating or writing the destination.
  const parsedMeta = parseProjectFile('project', projectJsonBuf.toString('utf8'));
  // Legacy bundles may carry tasks belonging to the exporting account.
  delete parsedMeta.videoOrders;
  const assetsIndexBuf = fileMap.get('assets-index.json');
  const parsedIndex = assetsIndexBuf
    ? storedAssetIndex(parseProjectFile('assets', assetsIndexBuf.toString('utf8')))
    : undefined;
  const canvasFiles = new Set(parsedMeta.canvases?.map((ref) => ref.file));
  const canvases = new Map<string, CanvasDocument>();
  const clearPackagedSourceIds = (doc: CanvasDocument): CanvasDocument => ({
    ...doc,
    nodes: doc.nodes.map((node) => {
      const clearRef = <T extends { relativePath?: string; sourceProjectId?: string }>(ref: T): T => {
        if (ref.sourceProjectId && ref.relativePath && fileMap.has(ref.relativePath)) {
          const copy = { ...ref };
          delete copy.sourceProjectId;
          return copy;
        }
        return ref;
      };
      const data = { ...node.data };
      if (data.inputAssets) data.inputAssets = data.inputAssets.map(clearRef);
      if (data.outputAssets) data.outputAssets = data.outputAssets.map(clearRef);
      if (data.takeHistory) {
        data.takeHistory = data.takeHistory.map((take) =>
          take.outputAssets
            ? { ...take, outputAssets: take.outputAssets.map(clearRef) }
            : take,
        );
      }
      return { ...node, data };
    }),
  });
  for (const [name, data] of fileMap) {
    if ((name.startsWith('canvases/') && name.endsWith('.canvas.json')) || canvasFiles.has(name)) {
      canvases.set(name, clearPackagedSourceIds(storedCanvas(parseProjectFile('canvas', data.toString('utf8')))));
    }
  }
  return { fileMap, parsedMeta, parsedIndex, canvases };
}

export async function importProjectZip(
  store: ProjectStore,
  zipBuffer: Buffer,
  opts: { name?: string; onProgress?: (percent: number) => void } = {},
): Promise<{ project: ProjectMetadata; canvas: CanvasDocument; missingAssets?: MissingArchiveAsset[] }> {
  const { fileMap, parsedMeta, parsedIndex, canvases } = await parseArchiveZip(zipBuffer, opts.onProgress);
  const missingAssets: MissingArchiveAsset[] = [];
  for (const canvas of canvases.values()) {
    checkCanvasAssets(canvas, name => fileMap.has(name), missingAssets, true);
  }
  const { id: newProjectId, rootDir: destRoot } = await store.reserveImportRoot(parsedMeta.id);
  opts.onProgress?.(70);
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
      await writeJsonAtomic(targetPath, canvasDoc);
      continue;
    }

    if (SESSION_DIRECTORIES.some((dir) => relName.startsWith(`${dir}/`)) && relName.endsWith('.json')) {
      const session = sessionDocument(data, newProjectId);
      if (session !== undefined) await writeJsonAtomic(targetPath, session);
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
  return { project: importedMeta, canvas, ...(missingAssets.length > 0 && { missingAssets }) };
}

export async function importCanvasFromZip(
  store: ProjectStore,
  projectId: string,
  zipBuffer: Buffer,
  opts: { name?: string; agentSource?: { canvasId: string; revision: string } } = {},
): Promise<CanvasDocument> {
  const project = await store.getProject(projectId);
  const { fileMap, parsedMeta, parsedIndex, canvases } = await parseArchiveZip(zipBuffer);

  // Pick the active canvas from the bundle, falling back to the first available canvas.
  const activeRef = parsedMeta.canvases?.find((c) => c.id === parsedMeta.activeCanvasId);
  const sourceCanvas =
    (activeRef ? canvases.get(activeRef.file) : undefined) ??
    [...canvases.values()][0];
  if (!sourceCanvas) {
    throw new Error('Invalid OpenTV template archive: no canvas found');
  }

  // Copy bundle assets into the target project directory without clobbering existing files.
  for (const [relName, data] of fileMap.entries()) {
    if (!relName.startsWith('assets/')) continue;
    const targetPath = path.join(project.rootDir, relName);
    if (existsSync(targetPath)) continue;
    await mkdir(path.dirname(targetPath), { recursive: true });
    await writeFile(targetPath, data);
  }

  if (parsedIndex && Object.keys(parsedIndex).length > 0) {
    await store.updateAssetIndex(project, (currentIndex) => {
      let changed = false;
      for (const [key, item] of Object.entries(parsedIndex)) {
        if (currentIndex[key]) continue;
        currentIndex[key] = {
          ...item,
          projectId: project.id,
          projectName: project.name,
        };
        changed = true;
      }
      return changed;
    });
  }

  const idMap = new Map<string, string>();
  const remappedNodes = sourceCanvas.nodes.map((node) => {
    const newId = `node-${randomUUID().slice(0, 8)}`;
    idMap.set(node.id, newId);
    const clonedData = structuredClone(node.data);
    clonedData.status = 'idle';
    delete clonedData.lastJobId;
    delete clonedData.errorMessage;
    return {
      ...structuredClone(node),
      id: newId,
      data: clonedData,
    };
  });
  const remappedEdges = sourceCanvas.edges
    .filter((edge) => idMap.has(edge.source) && idMap.has(edge.target))
    .map((edge) => ({
      ...structuredClone(edge),
      id: `edge-${randomUUID().slice(0, 8)}`,
      source: idMap.get(edge.source)!,
      target: idMap.get(edge.target)!,
      animated: false,
    }));

  return store.createCanvas(projectId, {
    name: opts.name?.trim() || sourceCanvas.name || parsedMeta.name || '模板画布',
    nodes: remappedNodes,
    edges: remappedEdges,
    agentSource: opts.agentSource,
  });
}
