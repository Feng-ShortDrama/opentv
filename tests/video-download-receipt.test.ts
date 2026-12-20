import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { formatConsumerAgentError, formatAgentToolSummary } from '../shared/agent-utils.ts';
import { classifyNodeError } from '../web/src/utils/monetization.ts';
import { formatUserError } from '../web/src/utils/errorDisplay.ts';
import { isOpenDesignVideoDownloadError } from '../shared/video-download-error.ts';
import { classifyDiagnosticError } from '../server/diagnostics.ts';

const forbidden = /未扣费|not charged|no charge/i;

function assertDownloadFailureCopy(text: string, locale: 'zh-CN' | 'en-US') {
  assert.doesNotMatch(text, forbidden);
  if (locale === 'zh-CN') assert.match(text, /视频已生成但下载失败/);
  else assert.match(text, /video was generated.*downloading failed/i);
}

test('video download failures never use pre-charge quota copy for 402 or 429 responses', () => {
  const cases = [
    'OpenDesign video download HTTP 402: {"code":"insufficient_balance"}',
    'OpenDesign video download HTTP 429: {"code":"video_concurrency_limit_exceeded"}',
    'OpenDesign video download HTTP 429: {"code":"tier_limit_exceeded"}',
  ];
  for (const raw of cases) {
    assert.equal(classifyNodeError(new Error(raw)), undefined);
    assertDownloadFailureCopy(formatUserError(raw, 'zh-CN', { errorCode: 'insufficient_balance' }), 'zh-CN');
    assertDownloadFailureCopy(formatUserError(raw, 'en-US', { errorCode: 'rate_limited' }), 'en-US');
    assertDownloadFailureCopy(formatConsumerAgentError(raw, true).summary, 'zh-CN');
    assertDownloadFailureCopy(formatConsumerAgentError(raw, false).summary, 'en-US');
    assertDownloadFailureCopy(formatAgentToolSummary({ tool: 'opentv_run_workflow', summary: raw }, true)!, 'zh-CN');
  }
});

test('video download HTTP 401 remains an expired-session message', () => {
  const raw = 'OpenDesign video download HTTP 401: session expired';
  const zh = formatUserError(raw, 'zh-CN', { errorCode: 'insufficient_balance' });
  const en = formatUserError(raw, 'en-US', { errorCode: 'rate_limited' });
  assert.match(zh, /登录已过期/);
  assert.match(en, /session expired/i);
  assert.doesNotMatch(zh, forbidden);
  assert.doesNotMatch(en, forbidden);
  assert.match(formatConsumerAgentError(raw, true).summary, /登录已过期/);
  assert.match(formatConsumerAgentError(raw, false).summary, /session expired/i);
  assert.equal(classifyNodeError(new Error(raw)), 'auth_expired');
  assert.equal(classifyNodeError({ phase: 'download', status: 401 }), 'auth_expired');
});

test('download phase objects bypass billing classification and still get the recovery copy', () => {
  const error = {
    phase: 'download',
    status: 402,
    message: 'finished video is unavailable',
    body: { code: 'insufficient_balance' },
  };
  assert.equal(isOpenDesignVideoDownloadError(error), true);
  assert.equal(classifyNodeError(error), undefined);
  assertDownloadFailureCopy(formatUserError(error, 'zh-CN'), 'zh-CN');
  assert.equal(classifyDiagnosticError({ ...error, message: 'OpenDesign video download HTTP 402: {"code":"insufficient_balance"}' }).category, 'media_error');
  assert.notEqual(classifyDiagnosticError('OpenDesign video download HTTP 402: {"code":"insufficient_balance"}').category, 'insufficient_balance');
});

test('video download toast never carries a billing card that hides its recovery copy', async () => {
  const source = await readFile(path.join(process.cwd(), 'web/src/store/useAppStore.ts'), 'utf8');
  const start = source.indexOf('export function linkBilling');
  const end = source.indexOf('\n}', start);
  assert.ok(start >= 0 && end > start);
  assert.match(source.slice(start, end), /isOpenDesignVideoDownloadError/);
});

test('NodeFrame does not report a paywall exposure when its video download CTA is hidden', async () => {
  const source = await readFile(path.join(process.cwd(), 'web/src/components/canvas/nodes/NodeFrame.tsx'), 'utf8');
  const hookStart = source.indexOf('const errorHookId =');
  const hookEnd = source.indexOf('const [errorEntryId', hookStart);
  assert.ok(hookStart >= 0 && hookEnd > hookStart);
  assert.match(source.slice(hookStart, hookEnd), /isVideoDownloadFailure/);
  assert.ok(source.indexOf('const isVideoDownloadFailure =') < hookStart);
});
