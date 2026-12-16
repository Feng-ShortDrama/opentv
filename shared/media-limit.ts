export type MediaLimit = 'video_concurrency_limit_exceeded' | 'tier_limit_exceeded' | 'rate_limited';

export function mediaLimitMessage(code: string | undefined, zh: boolean) {
  switch (code) {
    case 'video_concurrency_limit_exceeded':
      return zh ? '当前工作区视频并发已满，本次未扣费。请等运行中的视频完成后重试。'
        : 'Workspace video limit reached. Wait for a running video to finish, then retry. No charge.';
    case 'insufficient_balance':
      return zh ? '当前工作区额度不足，本次未扣费。' : 'Insufficient workspace credits. No charge.';
    case 'tier_limit_exceeded':
      return zh ? '当前工作区套餐不含此模型，本次未扣费。' : 'This workspace plan does not include this model. No charge.';
    case 'rate_limited':
      return zh ? '请求过于频繁，请稍后重试。' : 'Too many requests. Try again later.';
    case 'CANVAS_REVISION_CONFLICT':
      return zh ? '画布刚才有新变化，本次操作未生效。已为你更新到最新画布，请再试一次。'
        : 'The canvas just changed, so this action was not applied. Updated to the latest canvas — please try again.';
  }
}
