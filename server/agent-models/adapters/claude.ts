import { lookup, parseConfig } from '../engine/patch.ts';
import type { AgentAdapter, AgentContext, FieldEdit, SwitchTarget } from '../types.ts';
import { paths, probeCli, verifyFields } from './codex.ts';

const tiers = [
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'ANTHROPIC_DEFAULT_FABLE_MODEL',
];

const routingKeys = [
  'ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_MODEL', 'ANTHROPIC_SMALL_FAST_MODEL', ...tiers,
];
const otherProviders = [
  'ANTHROPIC_CUSTOM_HEADERS', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY', 'CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST',
];

function configFile(ctx: AgentContext) {
  return paths(ctx).resolve(ctx.home, ctx.env.CLAUDE_CONFIG_DIR?.trim() || '.claude', 'settings.json');
}

function fields(target: SwitchTarget): FieldEdit[] {
  return [
    { path: ['model'], value: target.model },
    { path: ['env', 'ANTHROPIC_BASE_URL'], value: target.linkBaseUrl.replace(/\/+$/, '') },
    { path: ['env', 'ANTHROPIC_AUTH_TOKEN'], value: target.apiKey, secret: true },
    ...tiers.map(key => ({ path: ['env', key], value: target.model })),
    // Don't send a previous provider's x-api-key to Link. Legacy model
    // overrides in settings.env also take precedence over the model setting.
    { path: ['env', 'ANTHROPIC_API_KEY'], value: undefined, secret: true },
    { path: ['env', 'ANTHROPIC_MODEL'], value: undefined },
    { path: ['env', 'ANTHROPIC_DEFAULT_MODEL'], value: undefined },
    { path: ['env', 'ANTHROPIC_SMALL_FAST_MODEL'], value: undefined },
  ];
}

function routingConflict(config: unknown) {
  const env = lookup(config, ['env']);
  if (!config || typeof config !== 'object' || Array.isArray(config)
    || (env !== undefined && (!env || typeof env !== 'object' || Array.isArray(env)))) {
    return 'Claude Code 配置格式无效。';
  }
  if (lookup(config, ['apiKeyHelper']) || otherProviders.some(key => lookup(env, [key]))) {
    return 'Claude Code 已配置其他认证方式或服务商。';
  }
}

async function unsupported(ctx: AgentContext) {
  const override = [...routingKeys, ...otherProviders].find(key => ctx.env[key]);
  if (override) return `环境变量 ${override} 可能覆盖 Claude Code 配置。`;
  const p = paths(ctx);
  const dir = {
    darwin: '/Library/Application Support/ClaudeCode',
    linux: '/etc/claude-code',
    win32: p.join(ctx.env.ProgramFiles || 'C:\\Program Files', 'ClaudeCode'),
  }[ctx.platform];
  const policy = parseConfig('json', await ctx.readText(p.join(dir, 'managed-settings.json')) ?? '');
  if (routingConflict(policy)
    || ['model', 'availableModels', 'modelOverrides'].some(key => lookup(policy, [key]) !== undefined)
    || routingKeys.some(key => lookup(policy, ['env', key]) !== undefined)
    || await ctx.exists(p.join(dir, 'managed-settings.d'))) {
    return '组织策略可能限制 Claude Code 模型或服务商。';
  }
  return routingConflict(parseConfig('json', await ctx.readText(configFile(ctx)) ?? ''));
}

export const claudeAdapter: AgentAdapter = {
  id: 'claude',
  displayName: 'Claude Code',
  restartHint: '切换或恢复后，请完全退出 Claude Code 并重新启动。',
  async detect(ctx) {
    const result = await probeCli(ctx, 'claude', '2.0.17', configFile(ctx), []);
    if (result.installed && !result.unsupportedReason) {
      try {
        result.unsupportedReason = await unsupported(ctx);
      } catch {
        result.unsupportedReason = '无法读取 Claude Code 配置或组织策略。';
      }
    }
    return result;
  },
  async planEnable(ctx, target) {
    return [{ file: configFile(ctx), format: 'json', private: true, edits: fields(target) }];
  },
  async verify(ctx, target) {
    try {
      const config = parseConfig('json', await ctx.readText(configFile(ctx)) ?? '');
      const conflict = routingConflict(config);
      if (conflict) return { ok: false, problems: [conflict] };
      return verifyFields(config, fields(target));
    } catch {
      return { ok: false, problems: ['settings.json'] };
    }
  },
};
