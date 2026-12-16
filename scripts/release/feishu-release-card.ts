import { createHmac } from 'node:crypto';
import { platforms, type Manifest } from './manifest.ts';

export function buildCard(manifest: Manifest, synced: boolean) {
  const { version, tag, channel, publishedAt, files } = manifest;
  const test = channel === 'test';
  const title = test ? 'OpenDesign TV 客户端测试版发布' : 'OpenDesign TV 客户端正式版发布';
  const releases = 'https://github.com/nexu-io/opendesign-tv/releases';
  const mirror = `https://mirror.inner.nexu.space/f/opentv/${test ? 'prerelease' : 'stable'}/${version}`;
  const origin = new URL(files[0].url).origin;
  const installScriptUrl = `${origin}/opentv/desktop/test/install.sh`;
  const useMacCurl = test && synced;
  const markdown = (content: string) => ({ tag: 'markdown', content });
  const mirrors: string[] = [];
  const manualMacLinks: string[] = [];
  const buttons = platforms.flatMap(({ id, label }) => {
    const file = files.find(f => f.platform === id);
    if (!file) return [];
    const url = synced ? file.url : `${releases}/download/${tag}/${file.name}`;
    mirrors.push(`[${label}](${mirror}/${file.name})`);
    if (useMacCurl && id.startsWith('mac-')) {
      manualMacLinks.push(`[${label} DMG](${url})`);
      return [];
    }
    return {
      tag: 'button', text: { tag: 'plain_text', content: label },
      type: id === 'mac-arm64' ? 'primary_filled' : 'default', width: 'fill',
      icon: { tag: 'standard_icon', token: 'download_outlined' },
      behaviors: [{ type: 'open_url', default_url: url, pc_url: url, ios_url: url, android_url: url }],
    };
  });
  mirrors.push('[历史版本](https://ops.inner.nexu.space/mirror/search?q=opentv)');
  const date = new Date(publishedAt).toISOString().slice(0, 16).replace('T', ' ');
  return {
    msg_type: 'interactive',
    card: {
      schema: '2.0',
      config: { summary: { content: `${title} · v${version}` } },
      header: { template: test ? 'blue' : 'green', title: { tag: 'plain_text', content: title } },
      body: {
        direction: 'vertical',
        elements: [
          markdown(`**版本**　v${version}\n**发布时间**　${date} UTC`),
          ...(useMacCurl ? [markdown([
            '**macOS 一键安装（推荐，自动校验签名与 SHA-256）**',
            `\`curl -fsSL ${installScriptUrl} | bash\``,
            `<font color='grey'>内网极速源：\`curl -fsSL ${installScriptUrl} | bash -s -- --mirror\`</font>`,
          ].join('\n'))] : []),
          ...buttons,
          ...(manualMacLinks.length > 0 ? [markdown(`**macOS 手动下载**\n${manualMacLinks.join(' · ')}`)] : []),
          markdown(`**内网极速下载（Mirror）**\n${mirrors.join(' · ')}`),
          { tag: 'hr' },
          markdown([
            '**安装提示**',
            test
              ? 'macOS 测试版默认签名并通过 Apple 公证。手动安装时，将 OpenDesign TV（OpenDesign TV.app）拖入「应用程序」后直接打开。\n' +
                '仅当发布者确认该包未公证且首次打开被拦截时，请先核对 SHA256SUMS.txt，再执行 `xattr -dr com.apple.quarantine \'/Applications/OpenDesign TV.app\'`。'
              : 'macOS 已签名并公证，拖入「应用程序」后直接打开。',
            'Windows 安装包若未签名，请先核对 SHA256SUMS.txt，再在 SmartScreen 中点「更多信息 → 仍要运行」。',
            ...(files.some(f => f.platform === 'linux-x64') ? ['Linux 运行 `chmod +x OpenDesign-TV-*.AppImage` 后打开。'] : []),
          ].join('\n')),
          markdown(`[GitHub 发布页](${releases}/tag/${tag})${test ? " · <font color='grey'>测试版不自动更新，请手动下载新版本。</font>" : ''}`),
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
