import { once } from 'node:events';
import { createServer } from './server.ts';
import { MediaNodeBusyError } from '../../server/workflows/video-reservation.ts';

const [projectId, canvasId, nodeId, phase] = process.argv.slice(2);
const studio = await createServer({ enableWatcher: false });
const { store, executor } = studio;
if (!store.mediaBatches) throw new Error('Missing video batch environment');
await studio.providers.getAccountStatus(true);
await executor.reconcileCanvasExecutionState(await store.getCanvas(projectId, canvasId));

const write = store.addProjectCost.bind(store);
store.addProjectCost = async (...args) => {
  const order = args[2];
  if (phase === 'before-second' && order?.batch?.index === 1) process.exit(42);
  if (phase === 'posted' && order?.taskId) process.exit(42);
  const project = await write(...args);
  if (order?.taskId) {
    if (phase === 'accepted' && order.status === 'pending') process.exit(42);
    if (phase === 'succeeded' && order.status === 'succeeded') process.exit(42);
    if (phase === 'saved' && order.status === 'saved') process.exit(42);
    if (phase === 'hold' && order.status === 'pending') {
      const release = once(process, 'message');
      process.send!('submitted');
      await release;
    }
  }
  return project;
};

const save = store.saveAssetBuffer.bind(store);
store.saveAssetBuffer = async (...args) => {
  const result = await save(...args);
  if (phase === 'file') process.exit(42);
  return result;
};

const setStatus = Reflect.get(executor, 'setNodeStatus').bind(executor);
Reflect.set(executor, 'setNodeStatus', async (...args: unknown[]) => {
  const canvas = await setStatus(...args);
  if (phase === 'canvas' && args[3] === 'completed') process.exit(42);
  return canvas;
});

try {
  await executor.runNode(projectId, canvasId, nodeId);
} catch (error) {
  if (phase !== 'contender' || !(error instanceof MediaNodeBusyError)) throw error;
  process.exitCode = 43;
} finally {
  await studio.close();
}
