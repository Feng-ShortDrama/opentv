export type UserErrorLocale = 'zh-CN' | 'en-US';

export type UserErrorCode =
  | 'insufficient_balance'
  | 'tier_limit_exceeded'
  | 'auth_expired'
  | 'rate_limited';

export interface FormatUserErrorOptions {
  errorCode?: UserErrorCode;
  context?: 'node' | 'agent' | 'toast' | 'general';
}

export function extractRequiredCredits(message?: string | null): number | undefined {
  if (!message) return undefined;
  const match = /required\s+credits\s*[:=]\s*(\d+)/i.exec(message);
  if (!match) return undefined;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function extractRawMessage(input: unknown): string {
  if (typeof input === 'string') return input.trim();
  if (input instanceof Error) return (input.message || '').trim();
  if (input && typeof input === 'object' && 'message' in input) {
    const msg = (input as { message?: unknown }).message;
    if (typeof msg === 'string') return msg.trim();
  }
  return '';
}

function detectByokProvider(raw: string): string | undefined {
  if (/atlas\s*cloud|atlascloud/i.test(raw)) return 'AtlasCloud';
  if (/wavespeed/i.test(raw)) return 'WaveSpeed';
  if (/volcengine|\bark\b/i.test(raw)) return 'Volcengine Ark';
  if (/\bfal\.ai\b|\bfal\s+(image|video|audio|api|http|request|submit)/i.test(raw)) return 'fal.ai';
  if (/\bopenai\b/i.test(raw)) return 'OpenAI';
  if (/\banthropic\b/i.test(raw)) return 'Anthropic';
  if (/compatible\s+(text|api|provider|http)/i.test(raw)) return 'API';
  return undefined;
}

function looksTechnical(raw: string): boolean {
  return (
    /\{\s*"[a-z0-9_]+"/i.test(raw) ||
    /\bHTTP\s*[45]\d{2}\b/i.test(raw) ||
    /\bOpenDesign\s+task\s+(failed|expired|cancelled|canceled|poll)/i.test(raw) ||
    /\bOpenDesign\s+(image|video|audio)\s+submit\b/i.test(raw) ||
    /\b(stderr|stdout|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|ENOENT|ERR_|TypeError:|ReferenceError:|SyntaxError:)\b/.test(raw) ||
    /\n\s*at\s+\S+\s+\(/.test(raw) ||
    /\bparameters\.[a-z_]+\b/i.test(raw) ||
    /\btask_id\b/i.test(raw)
  );
}

function hasCjk(text: string): boolean {
  return /[\u4e00-\u9fff]/.test(text);
}

function formatByErrorCode(
  code: UserErrorCode,
  raw: string,
  isZh: boolean,
): string {
  if (code === 'insufficient_balance') {
    const credits = extractRequiredCredits(raw);
    if (credits) {
      return isZh
        ? `OpenDesign 积分不足（本次需 ${credits} 积分），本次未扣费`
        : `Not enough OpenDesign credits (${credits} required, not charged)`;
    }
    return isZh
      ? 'OpenDesign 额度不足，本次未扣费'
      : 'OpenDesign credits exhausted (not charged)';
  }
  if (code === 'tier_limit_exceeded') {
    return isZh
      ? '当前套餐不含该多模态权益（Go Plus 起解锁图/视/音）'
      : 'Current plan does not include this multimodal tier (Go Plus+)';
  }
  if (code === 'auth_expired') {
    return isZh
      ? 'OpenDesign 登录已过期，当前画布与提示词已保留'
      : 'OpenDesign session expired (canvas and prompt preserved)';
  }
  return isZh
    ? '当前生成请求较多，请稍候几秒再试（未扣费）'
    : 'Too many requests right now. Wait a few seconds and try again (not charged).';
}

export function formatUserError(
  input: unknown,
  locale: UserErrorLocale = 'zh-CN',
  opts?: FormatUserErrorOptions,
): string {
  const isZh = locale === 'zh-CN';
  const raw = extractRawMessage(input);
  const context = opts?.context ?? 'general';

  if (opts?.errorCode) {
    return formatByErrorCode(opts.errorCode, raw, isZh);
  }

  if (!raw) {
    if (context === 'node') {
      return isZh ? '生成失败，请稍后重试' : 'Generation failed. Please try again.';
    }
    return isZh ? '操作未能完成，请稍后重试' : 'Something went wrong. Please try again.';
  }

  const byokProvider = detectByokProvider(raw);

  // 1. Billing / Credits / Quota (402)
  if (/\bHTTP\s*402\b|insufficient[_\s]*(balance|credits?)/i.test(raw)) {
    if (byokProvider) {
      return isZh
        ? `${byokProvider} 账户余额不足，请前往对应平台充值或切换其他模型`
        : `Insufficient balance on ${byokProvider}. Top up there or switch models.`;
    }
    return formatByErrorCode('insufficient_balance', raw, isZh);
  }

  // 2. Plan / Entitlement (403)
  if (
    /tier[_\s]*limit[_\s]*exceeded|plan[_\s]*required|not[_\s]*entitled|link_forbidden/i.test(raw) ||
    (/opendesign/i.test(raw) && /\bHTTP\s*403\b/i.test(raw))
  ) {
    return formatByErrorCode('tier_limit_exceeded', raw, isZh);
  }

  // 3. Auth / Session Expired (401)
  if (
    /session[_\s]*expired|auth[_\s]*expired|token[_\s]*expired|sign in to opendesign|opendesign account is not signed in/i.test(raw) ||
    (/opendesign/i.test(raw) && /\bHTTP\s*401\b/i.test(raw))
  ) {
    return formatByErrorCode('auth_expired', raw, isZh);
  }

  // 4. Rate Limit (429)
  if (/\bHTTP\s*429\b|rate[_\s]*limit|too[_\s]*many[_\s]*requests|quota\s*exceeded/i.test(raw)) {
    return formatByErrorCode('rate_limited', raw, isZh);
  }

  // 5. Upstream Temporary Outage (502 / 503 / 504)
  if (/\bHTTP\s*50[234]\b|service\s*unavailable|bad\s*gateway|gateway\s*timeout|upstream\s*unavailable/i.test(raw)) {
    return isZh
      ? '云端模型服务暂时繁忙，请稍后重试（未扣费）'
      : 'Cloud model service is temporarily busy. Please try again later (not charged).';
  }

  // 6. Director / Script JSON Parsing
  if (/director\s+(llm\s+output|json)|no\s+shots\s+returned\s+in\s+director/i.test(raw)) {
    return isZh
      ? '分镜脚本格式解析失败，请点击重试或切换文本模型'
      : 'Could not parse the storyboard script. Try again or switch text models.';
  }

  // 7. Timeout
  if (/timed\s*out|timeout\b|AbortError/i.test(raw)) {
    return isZh
      ? '生成超时，请点击重试（未生成结果不会扣费）'
      : 'Generation timed out. Please try again (incomplete runs are not charged).';
  }

  // 8. Empty Assets / Missing task_id
  if (/did\s+not\s+return\s+task_id|succeeded\s+without\s+assets|returned\s+no\s+(images?|videos?|audio)/i.test(raw)) {
    return isZh
      ? '模型本次未返回有效素材，请调整提示词或稍后重试'
      : 'No media was returned by the model. Adjust your prompt or try again.';
  }

  // 9. Speech text length / empty text / voice schema
  const textLimitMatch = /parameters\.text\s+exceeds\s+(\d+)\s+characters/i.exec(raw);
  if (textLimitMatch) {
    return isZh
      ? `配音文案超过模型上限（最多 ${textLimitMatch[1]} 字），请精简后重试`
      : `Voiceover text exceeds the ${textLimitMatch[1]}-character limit. Shorten it and try again.`;
  }
  if (/parameters\.text\s+must\s+not\s+be\s+empty/i.test(raw)) {
    return isZh ? '请输入配音文案后再生成' : 'Enter voiceover text before generating.';
  }
  if (/voice\s+schema\s+unavailable|no\s+supported\s+voice\s+available/i.test(raw)) {
    return isZh
      ? '该配音模型暂未加载到可用音色，请刷新模型列表或切换模型'
      : 'No supported voice is available for this model. Refresh the model list or switch models.';
  }

  // 10. Concurrency / Job Capacity
  if (/already\s+running\s+as\s+job|job\s+capacity\s+reached/i.test(raw)) {
    return isZh
      ? '当前已有任务在运行，请等待完成或先停止后再试'
      : 'A task is already running. Wait for it to finish or stop it first.';
  }

  // 11. Circular Graph
  if (/contains\s+a\s+cycle|cycle\s+detected/i.test(raw)) {
    return isZh
      ? '画布节点连线存在循环依赖，请检查并断开闭环后再运行'
      : 'The workflow has a circular connection. Break the loop before running.';
  }

  // 12. Video Extension / Reference Constraints
  if (/video\s+extension\s+requires\s+a\s+source\s+video|video-extend\s+support/i.test(raw)) {
    return isZh
      ? '视频续写需要连接源视频，并选择支持续写的视频模型'
      : 'Video extension requires a source video and a model that supports extend mode.';
  }

  // 13. Content Safety / Moderation
  if (/content[_\s]*policy|safety[_\s]*(filter|check|system)|moderation|nsfw|violates?\s+.*policy/i.test(raw)) {
    return isZh
      ? '提示词或参考图触发了安全审核，请调整描述后重试'
      : 'Your prompt or reference image triggered content safety checks. Adjust it and try again.';
  }

  // 14. Connector / Vela / OpenDesign Upload & Download
  if (/vela-cli/i.test(raw) && /not\s+found|ENOENT|missing/i.test(raw)) {
    return isZh
      ? '未检测到本地登录组件，请先重新安装或使用 API Key 接入'
      : 'Local sign-in helper not found. Reinstall it or use an API key instead.';
  }
  if (/vela\s+login/i.test(raw)) {
    return isZh
      ? 'OpenDesign 登录未完成或已取消，请重新点击登录'
      : 'OpenDesign sign-in was cancelled or did not finish. Try signing in again.';
  }
  if (/missing\s+runtimeKey|account\s+changed/i.test(raw)) {
    return isZh
      ? '登录状态已变更，请刷新账号状态后重试'
      : 'Account state changed. Refresh your account status and try again.';
  }
  if (/opendesign\s+upload|failed\s+to\s+fetch\s+reference\s+image/i.test(raw)) {
    return isZh
      ? '参考素材上传失败，请检查网络或素材格式后重试'
      : 'Reference upload failed. Check your network or file format and try again.';
  }
  if (/opendesign\s+video\s+download/i.test(raw)) {
    return isZh
      ? '生成结果下载失败，请稍后重试'
      : 'Failed to download the generated video. Please try again.';
  }

  // 15. BYOK Provider Errors
  if (byokProvider) {
    if (/\bHTTP\s*(401|403)\b|invalid\s*(api\s*)?key|unauthorized|authentication/i.test(raw)) {
      return isZh
        ? `${byokProvider} API Key 无效或无权限，请在「设置 → 模型服务」核对`
        : `Invalid or unauthorized ${byokProvider} API key. Check Settings → Model Providers.`;
    }
    return isZh
      ? `${byokProvider} 生成失败，请稍后重试或检查模型参数`
      : `${byokProvider} generation failed. Try again or check model parameters.`;
  }

  // 16. Local FFmpeg / H3 / ComfyUI / SGLang
  if (/ffmpeg/i.test(raw)) {
    if (/not\s+found|ENOENT/i.test(raw)) {
      return isZh
        ? '未检测到本地 FFmpeg，请先安装 FFmpeg 后再导出'
        : 'FFmpeg was not found locally. Install FFmpeg to export videos.';
    }
    return isZh
      ? '本地视频导出失败，请检查已连接的视频或音频素材是否完整'
      : 'Local video export failed. Check that your connected clips and audio are valid.';
  }
  if (/h3\.c|local\s+video\s+model/i.test(raw)) {
    return isZh
      ? '本地视频模型运行异常，请检查本机环境或切换云端模型'
      : 'Local video model failed to run. Check your local setup or switch to a cloud model.';
  }
  if (/comfyui|sglang|local\s+server|ECONNREFUSED/i.test(raw)) {
    return isZh
      ? '无法连接本地模型服务，请确认服务已启动后重试'
      : 'Could not connect to the local model service. Make sure it is running and try again.';
  }

  // 17. External CLI Agents
  if (
    /session\s+ended\s+unexpectedly|exited\s+with\s+code|\b(codex|claude\s*code|antigravity|pi\s+agent)\b.*\b(failed|exited|error|crashed)\b/i.test(raw)
  ) {
    return isZh
      ? '本地 Agent 会话意外中断，请检查工具登录状态后重试'
      : 'Local agent session ended unexpectedly. Check its sign-in status and try again.';
  }

  // 18. Archive / ZIP Import-Export
  if (/archive\s+exceeds|invalid\s+opentv\s+archive/i.test(raw)) {
    return isZh
      ? '项目压缩包格式无效或超出大小限制，请重新导出后再导入'
      : 'Project archive is invalid or too large. Export it again and retry.';
  }

  // 19. Network Errors
  if (/failed\s+to\s+fetch|network\s*error|fetch\s+failed|ECONNRESET|ENOTFOUND/i.test(raw)) {
    return isZh
      ? '网络连接异常，请检查网络或代理设置后重试'
      : 'Network connection failed. Check your network or proxy settings and try again.';
  }

  // 20. Generic English fallbacks when locale is zh-CN
  if (isZh) {
    if (/^node\s+execution\s+failed$/i.test(raw)) return '节点生成失败，请稍后重试';
    if (/^agent\s+request\s+failed$/i.test(raw)) return 'Agent 响应失败，请稍后重试';
    if (/^export\s+failed$/i.test(raw)) return '导出失败，请稍后重试';
    if (/^upload\s+failed$/i.test(raw)) return '上传失败，请稍后重试';
    if (/^failed\s+to\s+load\s+projects$/i.test(raw)) return '加载项目列表失败，请刷新重试';
    if (/^failed\s+to\s+save\s+settings$/i.test(raw)) return '保存设置失败，请稍后重试';
  }

  // 21. Catch-all sanitizer: never expose raw JSON, HTTP 4xx/5xx, stderr, or stack traces
  if (looksTechnical(raw)) {
    if (context === 'node') {
      return isZh ? '生成失败，请稍后重试' : 'Generation failed. Please try again.';
    }
    if (context === 'agent') {
      return isZh ? 'Agent 响应异常，请稍后重试' : 'Agent request failed. Please try again.';
    }
    return isZh ? '操作未能完成，请稍后重试' : 'Something went wrong. Please try again.';
  }

  // Preserve already-clean human-readable messages (e.g., localized validation errors)
  if (isZh && hasCjk(raw)) return raw;
  return raw;
}
