import { randomUUID } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Context } from 'hono';
import type { WorkflowJob } from '../../shared/types.ts';
import type { WorkflowExecutor } from './executor.ts';

const RETENTION_MS = 15 * 60_000;

interface Operation {
  jobId?: string;
  signal?: AbortSignal;
  progress: (percent: number, message: string, cancellable?: boolean) => void;
}

type Submission = Pick<WorkflowJob, 'kind' | 'message' | 'cancellable'> &
  Partial<Pick<WorkflowJob, 'projectId' | 'canvasId' | 'nodeId'>>;

// Only the single-job endpoint exposes results. Never publish documents or ZIPs
// in job:progress events or the jobs list.
export class HttpJobs {
  private executor: WorkflowExecutor;
  private results = new Map<string, unknown>();
  private archives = new Map<string, { directory: string; filename: string }>();
  private expiry = new Map<string, NodeJS.Timeout>();
  private closed = false;

  constructor(executor: WorkflowExecutor) {
    this.executor = executor;
  }

  result(id: string) {
    return this.results.get(id);
  }

  async run(c: Context, spec: Submission, work: (operation: Operation) => Promise<unknown>, status: 200 | 201 = 200) {
    if (c.req.query('wait') === '1') {
      const result = await work({ progress: () => {} });
      return result instanceof Response ? result : c.json(result, status);
    }

    const id = randomUUID();
    const controller = new AbortController();
    const queued = this.executor.upsertJob({
      projectId: '', canvasId: '', cancellable: false, ...spec,
      id, startedAt: new Date().toISOString(), status: 'queued', progress: 0,
    }, controller);
    const progress: Operation['progress'] = (percent, message, cancellable = queued.cancellable) => {
      this.executor.upsertJob({ ...queued, status: 'running', message, progress: percent, cancellable });
    };
    const execute = async () => {
      try {
        controller.signal.throwIfAborted();
        progress(1, spec.message ?? spec.kind);
        const result = await work({ jobId: id, signal: controller.signal, progress });
        const job = this.executor.getJob(id)!;
        if (job.status === 'cancelled' || job.status === 'error') return;
        this.results.set(id, result);
        // Node and workflow execution already emit their own terminal event.
        if (job.status !== 'completed') {
          this.executor.upsertJob({
            ...job, status: 'completed', progress: 100, message: '已完成', finishedAt: new Date().toISOString(),
          });
        }
      } catch (error) {
        const job = this.executor.getJob(id)!;
        if (job.status !== 'cancelled' && job.status !== 'error') {
          const message = error instanceof Error ? error.message : String(error);
          this.executor.upsertJob({
            ...job, status: 'error', message, error: message, finishedAt: new Date().toISOString(),
          });
        }
      } finally {
        this.scheduleExpiry(id);
      }
    };
    setImmediate(() => void execute());
    return c.json({ jobId: id, job: queued }, 202, { 'Cache-Control': 'no-store' });
  }

  // Schedule outside the request closure so large uploaded buffers can be collected.
  private scheduleExpiry(id: string) {
    if (this.closed) return this.expire(id);
    this.expiry.set(id, setTimeout(() => this.expire(id), RETENTION_MS).unref());
  }

  private expire(id: string) {
    clearTimeout(this.expiry.get(id));
    this.expiry.delete(id);
    this.results.delete(id);
    this.executor.forgetJob(id);
    void this.removeArchive(id);
  }

  async archive(id: string, buffer: Buffer, filename: string, requestUrl: string) {
    const directory = await mkdtemp(path.join(tmpdir(), 'opentv-export-'));
    try {
      await writeFile(path.join(directory, 'bundle.zip'), buffer);
      if (this.closed) throw new Error('Server closed');
      this.archives.set(id, { directory, filename });
      // Resolve from the submitted route to retain the gateway product prefix.
      return { filename, downloadUrl: new URL(`../../jobs/${id}/download`, requestUrl).pathname };
    } catch (error) {
      await rm(directory, { recursive: true, force: true });
      throw error;
    }
  }

  async download(id: string) {
    const archive = this.archives.get(id);
    if (!archive) return new Response('Archive not found', { status: 404 });
    const file = await openAsBlob(path.join(archive.directory, 'bundle.zip'));
    return new Response(file, { headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(archive.filename)}"`,
      'Content-Length': String(file.size),
      'Cache-Control': 'private, no-store',
    } });
  }

  private async removeArchive(id: string) {
    const archive = this.archives.get(id);
    if (!archive) return;
    this.archives.delete(id);
    await rm(archive.directory, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }

  async close() {
    this.closed = true;
    await Promise.all([...this.archives.keys()].map(id => this.removeArchive(id)));
    for (const id of this.expiry.keys()) this.expire(id);
  }
}
