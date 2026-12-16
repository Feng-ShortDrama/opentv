import { createHmac } from 'node:crypto';
import { platforms, type Manifest } from './manifest.ts';

function cleanItem(text: string) {
  const cleaned = text
    .replace(/(?:https?:\/\/)?github\.com\/[^/\s]+\/[^/\s]+\/(?:pull|actions\/runs|commit)\/[\w./?=&%#-]+/gi, '')
    .replace(/\[[^[\]]*\]\(\)|<>/g, '')
    .replace(/\bPR\s*#?\d+|\b(?:Actions\s+)?run\s*(?:#\d+|\d{5,})|#\d+/gi, '')
    .replace(/(?:\bcommit\s+)?\b[\da-f]{7,}\b/gi, '')
    .replace(/\b(?:OPEND|OPENTV)-\d+\b|\b[A-Z][A-Z0-9]+-\d{2,}\b/g, '')
    .replace(/`\s*`/g, '')
    .replace(/\(\s*\)|（\s*）/g, '')
    .replace(/\s+([，。！？,.!?])/g, '$1')
    .replace(/\s+/g, ' ').trim();
  return /[\p{L}\p{N}]/u.test(cleaned) ? cleaned : '';
}

function releaseItems(body: string) {
  const summary = /<!--\s*feishu-summary\s*-->([\s\S]*?)<!--\s*\/feishu-summary\s*-->/.exec(body);
  const bullet = /^\s*(?:[-*+]|\d+[.)])\s+(.+)/;
  if (summary) {
    return summary[1].split(/\r?\n/).map(line => cleanItem(bullet.exec(line)?.[1] ?? '')).filter(Boolean);
  }

  const chinese: string[] = [];
  const english: string[] = [];
  let section: string[] | undefined;
  for (const line of body.split(/\r?\n/)) {
    const heading = /^#{1,6}\s+(.+)/.exec(line)?.[1].trim();
    if (heading) {
      if (/^(新功能与改进|问题修复)$/.test(heading)) section = chinese;
      else if (/^(what['’]s new|fixes)$/i.test(heading)) section = english;
      else section = undefined;
      continue;
    }
    if (!section) continue;
    const lead = /^\*\*(.+?)\*\*/.exec(bullet.exec(line)?.[1] ?? '')?.[1];
    const item = lead && cleanItem(lead);
    if (item) section.push(item);
  }
  // Bilingual notes repeat the same list. Keep the Chinese version when available.
  return chinese.length ? chinese : english;
}

function highlights(body: string, releaseUrl: string) {
  const items = releaseItems(body);
  let truncated = items.length > 6;
  const lines = items.slice(0, 6).map(item => {
    const chars = Array.from(item);
    if (chars.length <= 60) return '- ' + item;
    truncated = true;
    return '- ' + chars.slice(0, 59).join('') + '…';
  });
  if (truncated || !lines.length) lines.push(`[查看完整说明](${releaseUrl})`);
  return ['**本次更新**', ...lines].join('\n');
}

export function buildCard(manifest: Manifest, synced: boolean, body: string | null = null) {
  const { version, tag, channel, files } = manifest;
  const test = channel === 'test';
  const title = `OpenDesign TV v${version}${test ? ' 测试版' : ''} 已发布`;
  const releases = 'https://github.com/nexu-io/opendesign-tv/releases';
  const releaseUrl = `${releases}/tag/${tag}`;
  const mirror = `https://mirror.inner.nexu.space/f/opentv/${test ? 'prerelease' : 'stable'}/${version}`;
  const markdown = (content: string) => ({ tag: 'markdown', content });
  const mirrors: string[] = [];
  const buttons = platforms.flatMap(({ id, label }) => {
    const file = files.find(f => f.platform === id);
    if (!file) return [];
    const url = synced ? file.url : `${releases}/download/${tag}/${file.name}`;
    mirrors.push(`[${label}](${mirror}/${file.name})`);
    return {
      tag: 'button', text: { tag: 'plain_text', content: label },
      type: id === 'mac-arm64' ? 'primary_filled' : 'default', width: 'fill',
      icon: { tag: 'standard_icon', token: 'download_outlined' },
      behaviors: [{ type: 'open_url', default_url: url, pc_url: url, ios_url: url, android_url: url }],
    };
  });
  mirrors.push(`[GitHub 发布页](${releaseUrl})`);
  return {
    msg_type: 'interactive',
    card: {
      schema: '2.0',
      config: { summary: { content: title } },
      header: { template: test ? 'blue' : 'green', title: { tag: 'plain_text', content: title } },
      body: {
        direction: 'vertical',
        elements: [
          markdown(highlights(body ?? '', releaseUrl)),
          ...buttons,
          ...(test ? [markdown('测试版不自动更新，请手动下载新版本。')] : []),
          {
            ...markdown(`<font color='grey'>内网镜像下载 ${mirrors.join(' · ')}</font>`),
            text_size: 'notation',
          },
        ],
      },
    },
  };
}

export async function send(card: ReturnType<typeof buildCard>, webhook: string, secret?: string) {
  if (!/^https:\/\/open\.(feishu\.cn|larksuite\.com)\/open-apis\/bot\/v2\/hook\/[\w-]+$/.test(webhook)) {
    throw new Error('Invalid Feishu webhook');
  }
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = secret ? {
    timestamp, sign: createHmac('sha256', `${timestamp}\n${secret}`).digest('base64'),
  } : {};
  const response = await fetch(webhook, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
    body: JSON.stringify({ ...card, ...signature }), signal: AbortSignal.timeout(15_000),
  }).catch(() => { throw new Error('Feishu request failed'); });
  const result = await response.json().catch(() => null);
  if (!response.ok || (result?.code ?? result?.StatusCode) !== 0) {
    throw new Error(`Feishu rejected card (HTTP ${response.status})`);
  }
}
