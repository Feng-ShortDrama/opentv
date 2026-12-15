import { posix, win32 } from 'node:path';
import { isMap, parseDocument } from 'yaml';
import type { AgentAdapter, AgentContext, FieldEdit, SwitchTarget } from '../types.ts';
import { detectCli } from './opencode.ts';

const provider = 'opentv-go';

async function location(ctx: AgentContext) {
  const path = ctx.platform === 'win32' ? win32 : posix;
  const local = ctx.env.LOCALAPPDATA?.trim() || path.join(ctx.home, 'AppData', 'Local');
  const home = ctx.env.HERMES_HOME?.trim() || (ctx.platform === 'win32'
    ? path.join(local, 'hermes') : path.join(ctx.home, '.hermes'));
  if (!path.isAbsolute(home)) throw new Error('Hermes 配置目录必须是绝对路径。');

  // HERMES_HOME may already point directly at a named profile.
  const pinned = path.basename(path.dirname(home)) === 'profiles';
  const profile = pinned ? '' : (await ctx.readText(path.join(home, 'active_profile')))?.trim().toLowerCase();
  const named = profile && profile !== 'default';
  if (named && !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(profile)) throw new Error('Hermes 活动 profile 名称无效。');
  const dir = named ? path.join(home, 'profiles', profile) : home;
  const file = path.join(dir, 'config.yaml');
  const notes = ['仅切换当前活动的 Hermes profile，其他 profile 保持不变。'];
  if (named && !await ctx.exists(dir) && !await ctx.exists(file)) throw new Error('Hermes 活动 profile 不存在。');
  return { file, home, notes };
}

async function config(ctx: AgentContext, file: string) {
  const doc = parseDocument(await ctx.readText(file) ?? '');
  if (doc.errors.length || doc.warnings.length || (doc.contents && !isMap(doc.contents))) {
    throw new Error('Hermes 配置不是有效的 YAML 映射。');
  }
  for (const path of [['model'], ['providers'], ['providers', provider]]) {
    if (doc.hasIn(path) && !isMap(doc.getIn(path, true))) throw new Error('Hermes 模型和服务商配置必须是映射。');
  }
  const version = doc.get('_config_version');
  if (typeof version === 'number' && version < 12) throw new Error('请先升级 Hermes 配置以使用 providers。');
  return doc;
}

function fields(target: SwitchTarget): FieldEdit[] {
  const prefix = ['providers', provider];
  return [
    { path: [...prefix, 'api_mode'], value: 'chat_completions' },
    { path: [...prefix, 'base_url'], value: target.linkBaseUrl.replace(/\/+$/, '') + '/v1' },
    { path: [...prefix, 'api_key'], value: target.apiKey, secret: true },
    { path: ['model', 'provider'], value: provider },
    { path: ['model', 'default'], value: target.model },
  ];
}

export const hermesAdapter: AgentAdapter = {
  id: 'hermes',
  displayName: 'Hermes',
  restartHint: '在当前 profile 下新开 Hermes 会话后生效。',
  async detect(ctx) {
    const cli = await detectCli(ctx, 'hermes');
    try {
      const { file, home, notes } = await location(ctx);
      const installed = cli.installed || await ctx.exists(file) || await ctx.exists(home);
      const result = { ...cli, installed, configFiles: [file], notes };
      try {
        await config(ctx, file);
        return result;
      } catch {
        return { ...result, unsupportedReason: '请检查 Hermes 配置格式及 providers 支持情况。' };
      }
    } catch {
      return { ...cli, installed: true, configFiles: [], notes: [], unsupportedReason: '无法确定 Hermes 活动 profile。' };
    }
  },
  async planEnable(ctx, target) {
    const { file } = await location(ctx);
    await config(ctx, file);
    return [{ file, format: 'yaml', private: true, edits: fields(target) }];
  },
  async verify(ctx, target) {
    try {
      const { file } = await location(ctx);
      const doc = await config(ctx, file);
      const problems = fields(target)
        .filter(({ path, value }) => doc.getIn(path) !== value)
        .map(({ path }) => path.join('.'));
      return { ok: !problems.length, problems };
    } catch {
      return { ok: false, problems: ['无法读取或解析 Hermes 配置。'] };
    }
  },
};
