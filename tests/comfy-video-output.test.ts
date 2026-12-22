import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { generateLocalVideo } from '../server/providers/local-video.ts';
import { VALID_MP4_BUFFER } from './fixtures/media.ts';

type Graph = Record<string, { class_type: string; inputs: Record<string, unknown> }>;

async function submit(t: TestContext, info: Record<string, unknown>, engine = 'comfyui') {
  t.mock.property(process, 'env', { OPENTV_LOCAL_H3_WORKFLOW: '' });
  const prompts: Graph[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const route = new URL(url).pathname;
    if (route === '/object_info') return Response.json(info);
    if (route === '/prompt') {
      prompts.push(JSON.parse(String(init.body)).prompt);
      return Response.json({ prompt_id: 'job' });
    }
    if (route === '/history/job') return Response.json({ job: {
      outputs: { 4: { images: [{ filename: 'clip.mp4', type: 'output' }] } },
    } });
    if (route === '/view') return new Response(new Uint8Array(VALID_MP4_BUFFER));
    assert.fail('Unexpected route ' + route);
  });
  const result = await generateLocalVideo({
    notes: 'engine=' + engine, model: 'local/minimax-h3-fl2va', prompt: 'test', duration: 2, seed: 42,
  });
  assert.deepEqual(result.outputs[0].buffer, VALID_MP4_BUFFER);
  assert.equal(prompts.length, 1);
  return prompts[0];
}

const SaveVideo = { input: { required: { video: ['VIDEO'], format: ['COMFY_DYNAMICCOMBO_V3'] } } };
const CreateVideo = { input: { required: { images: ['IMAGE'], fps: ['FLOAT'] }, optional: { audio: ['AUDIO'] } } };

test('ComfyUI turns sampler frames into a video before passing them to native SaveVideo', async t => {
  const graph = await submit(t, { MiniMaxH3Sampler: { output: ['IMAGE'] }, CreateVideo, SaveVideo });
  assert.equal(graph[1].class_type, 'MiniMaxH3Loader');
  assert.equal(graph[2].class_type, 'MiniMaxH3Sampler');
  assert.deepEqual(graph[2].inputs.model, ['1', 0]);
  assert.equal(graph[2].inputs.frames, 48);
  assert.deepEqual(graph[3], { class_type: 'CreateVideo', inputs: { images: ['2', 0], fps: 24 } });
  assert.deepEqual(graph[4], { class_type: 'SaveVideo', inputs: {
    video: ['3', 0], filename_prefix: 'opentv_h3', format: 'mp4', 'format.codec': 'h264',
  } });
});

test('FreeVideo connects the declared frame and audio slots and keeps the generator frame rate', async t => {
  const graph = await submit(t, {
    FreeVideoMiniMaxH3: { output: ['AUDIO', 'IMAGE'] }, CreateVideo, SaveVideo,
  }, 'freevideo');
  assert.equal(graph[1].inputs.num_frames, 48);
  assert.equal(graph[1].inputs.seed, 42);
  assert.equal(graph[1].inputs.prompt, 'test');
  assert.deepEqual(graph[2], { class_type: 'CreateVideo', inputs: {
    images: ['1', 1], fps: graph[1].inputs.fps, audio: ['1', 0],
  } });
  assert.deepEqual(graph[3].inputs.video, ['2', 0]);
});

test('a native VIDEO output goes straight to SaveVideo with the older flat codec input', async t => {
  const graph = await submit(t, {
    FreeVideoGenerate: { output: ['IMAGE', 'VIDEO'] },
    SaveVideo: { input: { required: { video: ['VIDEO'], format: [['auto', 'mp4']], codec: [['auto', 'h264']] } } },
  }, 'freevideo');
  assert.equal(Object.keys(graph).length, 2);
  assert.deepEqual(graph[2], { class_type: 'SaveVideo', inputs: {
    video: ['1', 1], filename_prefix: 'opentv_h3', format: 'mp4', codec: 'h264',
  } });
});

test('uses VHS when native SaveVideo cannot take frames and CreateVideo is unavailable', async t => {
  const graph = await submit(t, { SaveVideo, VHS_VideoCombine: {}, MiniMaxH3Sampler: { output: ['IMAGE'] } });
  assert.deepEqual(graph[3], { class_type: 'VHS_VideoCombine', inputs: {
    images: ['2', 0], frame_rate: 24, filename_prefix: 'opentv_h3', format: 'video/h264-mp4',
    loop_count: 0, pingpong: false, save_output: true,
  } });
});

test('a custom SaveVideo that takes images keeps the legacy frame inputs', async t => {
  const graph = await submit(t, { CreateVideo, SaveVideo: { input: { required: { images: ['IMAGE'] } } } });
  assert.deepEqual(graph[3], { class_type: 'SaveVideo', inputs: {
    images: ['2', 0], frame_rate: 24, filename_prefix: 'opentv_h3', format: 'video/h264-mp4',
  } });
});

test('does not queue a graph with no compatible video saver', async t => {
  await assert.rejects(submit(t, { SaveVideo, MiniMaxH3Sampler: { output: ['IMAGE'] } }), /CreateVideo or VHS_VideoCombine/);
});

test('does not feed a VIDEO output into an image-only saver', async t => {
  await assert.rejects(submit(t, { VHS_VideoCombine: {}, FreeVideoGenerate: { output: ['VIDEO'] } }, 'freevideo'),
    /IMAGE output or a VIDEO output with native SaveVideo/);
});
