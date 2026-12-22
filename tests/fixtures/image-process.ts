import { appendFileSync } from 'node:fs';
import { once } from 'node:events';
import path from 'node:path';
import { ProjectStore } from '../../server/projects/store.ts';
import { WorkflowExecutor } from '../../server/workflows/executor.ts';
import { ImageBatch, ImageNodeBusyError } from '../../server/workflows/image-batches.ts';
import { makeValidPng } from './media.ts';

const [root, projectId, canvasId, nodeId, phase] = process.argv.slice(2);
const store = new ProjectStore(root, {}, { OPENTV_MEDIA_BATCHES: '1' });
const unexpected = async (): Promise<never> => { throw new Error('Unexpected provider'); };
let slot = -1;

function crash(point: string) {
  if (phase === point && slot === 1) process.exit(42);
}

const saveAsset = store.saveAssetBuffer.bind(store);
store.saveAssetBuffer = async (...args) => {
  const asset = await saveAsset(...args);
  crash('file');
  return asset;
};

const committed = ImageBatch.prototype.committed;
ImageBatch.prototype.committed = function (canvas) {
  crash('canvas');
  committed.call(this, canvas);
  crash('ledger');
};

const executor = new WorkflowExecutor(store, {
  async generateImage({ batchItem, beforeDispatch }) {
    if (!batchItem) throw new Error('Missing image batch');
    const key = batchItem.prepare({ accountHash: 'member', workspaceId: 'team' }, 'fixture');
    slot = Number(/-b(\d+)-r\d+$/.exec(key)![1]);
    if (!batchItem.taskId) {
      await beforeDispatch?.();
      batchItem.dispatch('generate', JSON.stringify({ slot }), []);
      appendFileSync(path.join(root, 'posts'), key + '\n');
      crash('posted');
      if (phase === 'hold' && !slot) {
        const release = once(process, 'message');
        process.send!('submitted');
        await release;
      }
      batchItem.accepted('task-' + slot);
      crash('accepted');
    } else if (batchItem.taskId !== 'task-' + slot) throw new Error('Wrong task lookup');
    crash('remote');
    return { model: 'fixture', outputs: [{ buffer: makeValidPng(slot + 1), mimeType: 'image/png' }] };
  },
  generateVideo: unexpected, generateText: unexpected, generateAudio: unexpected,
});

try {
  await executor.runNode(projectId, canvasId, nodeId);
} catch (error) {
  if (phase !== 'contender' || !(error instanceof ImageNodeBusyError)) throw error;
  process.exitCode = 43;
}
