import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOptimizeSystemPrompt,
  optimizeNodePrompt,
} from '../server/prompt-optimizer.ts';
import { getDefaultNodeDimensions } from '../shared/canvas-graph.ts';

describe('prompt-optimizer', () => {
  it('builds scenario-specific system prompts for every node type', () => {
    const imgSys = buildOptimizeSystemPrompt({
      prompt: '赛博长安夜景',
      nodeType: 'image',
      mode: 'text-to-image',
      aspectRatio: '16:9',
      locale: 'zh-CN',
      styleHints: ['赛博朋克'],
    });
    assert.match(imgSys, /影视级文生图/);
    assert.match(imgSys, /16:9/);
    assert.match(imgSys, /赛博朋克/);

    const vidSys = buildOptimizeSystemPrompt({
      prompt: 'Slow dolly in on neon street',
      nodeType: 'video',
      mode: 'first-last-frame',
      locale: 'en-US',
    });
    assert.match(vidSys, /First-to-last frame/);

    const musicSys = buildOptimizeSystemPrompt({
      prompt: '紧张悬疑电子配乐',
      nodeType: 'audio',
      mode: 'text-to-music',
      locale: 'zh-CN',
    });
    assert.match(musicSys, /背景配乐/);

    const sfxSys = buildOptimizeSystemPrompt({
      prompt: 'Rain on metal roof',
      nodeType: 'audio',
      mode: 'text-to-sfx',
      locale: 'en-US',
    });
    assert.match(sfxSys, /Sound effects/);

    const stageSys = buildOptimizeSystemPrompt({
      prompt: '审讯室双人对峙',
      nodeType: 'stage3d',
      locale: 'zh-CN',
    });
    assert.match(stageSys, /3D 虚拟片场/);
  });

  it('uses LLM when available, strips wrapping quotes, and preserves @mentions', async () => {
    const res = await optimizeNodePrompt(
      {
        async generateText() {
          return {
            text: '“雨夜朱雀大街霓虹流光，电影级缓慢推镜跟拍，湿润青石板倒映全息灯笼。”',
            model: 'test-llm',
          };
        },
      },
      {
        prompt: '@图1 剑客站在雨夜街头',
        nodeType: 'video',
        mode: 'image-to-video',
        locale: 'zh-CN',
      },
    );

    assert.equal(res.source, 'llm');
    assert.equal(res.model, 'test-llm');
    assert.ok(res.optimizedPrompt.includes('@图1'), 'must preserve @mention token');
    assert.ok(!res.optimizedPrompt.startsWith('“'), 'must strip wrapping quotes');
  });

  it('falls back cleanly when provider is unavailable or throws', async () => {
    const res = await optimizeNodePrompt(
      {
        async generateText() {
          throw new Error('No text provider configured');
        },
      },
      {
        prompt: '@角色A 站在古风亭台下',
        nodeType: 'image',
        mode: 'text-to-image',
        locale: 'zh-CN',
      },
    );

    assert.equal(res.source, 'local');
    assert.ok(res.optimizedPrompt.includes('@角色A'));
    assert.ok(res.optimizedPrompt.length > '@角色A 站在古风亭台下'.length);
  });

  it('uses generous default node dimensions for 16:9 and content nodes', () => {
    assert.equal(getDefaultNodeDimensions('image', '16:9').width, 520);
    assert.equal(getDefaultNodeDimensions('video', '16:9').width, 520);
    assert.equal(getDefaultNodeDimensions('stage3d').width, 424);
    assert.ok(getDefaultNodeDimensions('text').width >= 360);
    assert.ok(getDefaultNodeDimensions('director').width >= 420);
  });
});
