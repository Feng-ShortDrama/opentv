import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { bilingualModelAdvice } from '../../shared/model-advice-copy.ts';
import { turnLanguage } from '../../server/agents/turn-language.ts';
import { TurnSummary } from '../../server/agents/turn-summary.ts';
import { canvasFixture, loadUi, sessionFixture } from '../helpers/agent-context-fixture.ts';

test('native turns and queued messages carry the resolved UI language', async t => {
  const { store, api } = await loadUi(t);
  const session = { ...sessionFixture(), agentId: 'opentv-native' };
  store.setState({
    locale: 'ja-JP', activeProjectId: 'p', activeCanvasId: 'a',
    models: [{ id: 'model', providerId: 'fixture', modality: 'text', available: true }],
    canvases: { 'p:a': canvasFixture() }, sessions: { p: [session] },
    refreshProjectAssets: async () => {},
  });
  const sent: string[] = [];
  api.startAgentTurn = async (_: string, _sid: string, body: { locale: string }) => {
    sent.push(body.locale);
    return { session };
  };
  api.enqueueAgentMessage = async (_: string, _sid: string, body: { locale: string }) => {
    sent.push(body.locale);
    return session;
  };
  const draft = { agentId: 'opentv-native', canvasId: 'a', content: 'gpt-4o' };
  await store.getState().startAgentTurn('p', 's', draft);
  store.setState({ locale: 'ko-KR' });
  await store.getState().enqueueAgentMessage('p', 's', draft);
  assert.deepEqual(sent, ['ja-JP', 'ko-KR']);
});

test('fallback summaries keep counts, omit raw errors and use the current language', async () => {
  for (const [locale, count, failure] of [
    ['zh-CN', '创建 2 个节点', '执行失败'],
    ['en-US', 'Created 2 nodes', 'Failed'],
    ['ja-JP', 'ノードを2個', '実行できませんでした'],
    ['ko-KR', '노드 2개', '실패했습니다'],
  ] as const) {
    const { copy } = turnLanguage('https://example.org', locale);
    const summary = new TurnSummary(copy);
    summary.record('batch_build_workflow', { createdNodeIds: ['a', 'b'] });
    summary.record('batch_build_workflow', { blockedNodes: [
      { nodeId: 'voice', label: 'Narration', modality: 'audio', reason: 'No available TTS model. 请选择可用模型。' },
    ] });
    summary.record('add_node', { error: 'private dialogue' });
    const text = await summary.fallback(tmpdir(), 10);
    assert.ok(text.includes(count) && text.includes(failure) && text.includes('10'), text);
    assert.match(text, /Narration.*TTS/);
    if (locale !== 'zh-CN') assert.doesNotMatch(text, /请选择可用模型/);
    assert.doesNotMatch(text, /private dialogue/);
  }
});

test('English summaries handle bilingual provider names and Chinese-only catalog warnings', async () => {
  const summary = new TurnSummary(turnLanguage('', 'en-US').copy);
  const disabled = bilingualModelAdvice({ failure: { code: 'disabled' } }, { id: 'router', name: 'OpenRouter' });
  summary.record('batch_build_workflow', { blockedNodes: [
    { nodeId: 'disabled', reason: disabled },
    { nodeId: 'ark', reason: '请在模型供应商设置中启用火山方舟（Volcengine Ark）并配置 API Key。' },
  ] });
  const text = await summary.fallback(tmpdir());
  assert.match(text, /OpenRouter or the selected model is disabled. Check Settings./);
  assert.match(text, /ark. .+settings/i);
  assert.doesNotMatch(text, /\p{Script=Han}/u);
});

test('request language across UI locales, ignoring model names, files and quoted text', () => {
  for (const [query, expected] of [
    ['Create a 30s short film in Chinese ink style', 'en-US'],
    ['Build a trailer in Japanese anime style', 'en-US'],
    ['做一个赛博短片，旁白用英语配音', 'zh-CN'],
    ['Make a film in Chinese ink wash style. Reply in English.', 'en-US'],
    ['Prompt: a rainy night with neon lights', 'en-US'],
    ['剧本：雨夜街头，侦探独自前行。', 'zh-CN'],
    ['Create a title for 《长安三万里》', 'en-US'],
    ['Give 星河 a new costume', 'zh-CN'],
    ['用 nano banana pro 生成封面', 'zh-CN'],
    ['nano banana pro で絵コンテを作って', 'ja-JP'],
    ['nano banana pro로 스토리보드 만들어줘', 'ko-KR'],
    ['做个 ai short drama 分镜', 'zh-CN'],
    ['请帮我优化这个节点的 prompt，把 camera angle 和 lighting 调暗一点', 'zh-CN'],
    ['帮我改一下画风/比例', 'zh-CN'],
    ['把这个视频改成16:9/赛博朋克风格', 'zh-CN'],
    ['用视频/音频合成一个短片', 'zh-CN'],
    ['映像スタイル/比率を変更してください', 'ja-JP'],
    ['帮我修改雨夜.mp4', 'zh-CN'],
    ['看看assets/videos/a.mp4', 'zh-CN'],
    ['看看https://example.org/hello', 'zh-CN'],
    ['assets/videos/...中文.mp4', null], ['assets/videos', null], ['星河', 'zh-CN'],
    ['Edit C:\\assets\\雨夜.mp4', 'en-US'],
    ['한글と漢字', 'ja-JP'], ['漢字와 한글', 'ko-KR'],
    ['Reply in English. Give 星河 a new costume', 'en-US'],
    ['Plan a short film', 'en-US'],
    ['请改用中文做水墨风', 'zh-CN'],
    ['Edit assets/videos/雨夜街头.mp4 with this soundtrack', 'en-US'],
    ['Edit assets/videos/雨夜街头.mp4', 'en-US'],
    ['请用英文回复，旁白用日语配音', 'en-US'],
    ['日本語で回答してください', 'ja-JP'],
    ['영어로 대답해 주세요', 'en-US'],
    ['用 Nano Banana Pro 生成封面', 'zh-CN'],
    ['Nano Banana Pro で画像を作って', 'ja-JP'],
    ['做个 AI Short Drama 分镜', 'zh-CN'],
    ['用 Seedance 2.0 Pro 生成视频', 'zh-CN'],
    ['Seedance 2.0 Pro로 영상 만들어줘', 'ko-KR'],
    ['Keep this dialogue: 这是台词', 'en-US'],
    ['Plan a shot with “保留这句台词”', 'en-US'],
    ['Edit 雨夜街头.mp4', 'en-US'],
    ['Continue.', 'en-US'], ['Hello!', 'en-US'], ['Yes.', 'en-US'],
    ['Seedance 2.0 Pro', null], ['Nano Banana Pro', null], ['gpt-4o', null],
    ['雨夜街头.mp4', null], ['https://example.org/hello', null], ['《长安三万里》', null],
  ] as const) {
    for (const ui of ['zh-CN', 'en-US', 'ja-JP', 'ko-KR'] as const) {
      assert.equal(turnLanguage(query, ui).locale, expected ?? ui, query + ' / ' + ui);
    }
  }
});
