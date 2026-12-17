import { useEffect, useState } from 'react';
import { appUpdates, getHost, parseUpdateReady, type UpdateReadyAction, type UpdateReadyState } from '../../host';
import type { Locale } from '../../i18n/locale';

// The desktop main process owns staging, dismissal and telemetry. The renderer
// only displays its state and forwards the user's choice.
export function useUpdateReady(): UpdateReadyState | null {
  const host = getHost();
  const [state, setState] = useState<UpdateReadyState | null>(null);
  const supported = host.surface === 'desktop' && host.available(appUpdates);
  useEffect(() => {
    if (!supported) return;
    const stop = host.subscribe(appUpdates, 'ready', value => setState(parseUpdateReady(value)));
    return () => {
      stop();
      setState(null);
    };
  }, [host, supported]);
  return supported ? state : null;
}

export function sendUpdateReadyAction(action: UpdateReadyAction, version: string, source: 'banner' | 'settings' = 'banner') {
  return getHost().invoke(appUpdates, 'readyAction', { action, version, source }).catch(() => ({ ok: false }));
}

const text = {
  'zh-CN': {
    title: (version: string) => `OpenDesign TV ${version} 新版本已就绪`,
    body: '重启即可完成更新。重启前会保存画布；有生成或 Agent 任务在运行时会先提示你。',
    restart: '立即重启更新',
    later: '稍后',
    status: (version: string) => `新版本 ${version} 已就绪`,
    region: '应用更新',
  },
  'en-US': {
    title: (version: string) => `OpenDesign TV ${version} is ready`,
    body: 'Restart to finish updating. Your canvas is saved first, and you are asked to wait if generations or agents are running.',
    restart: 'Restart to Update',
    later: 'Later',
    status: (version: string) => `Version ${version} is ready to install`,
    region: 'App update',
  },
  'ja-JP': {
    title: (version: string) => `OpenDesign TV ${version} の準備ができました`,
    body: '再起動すると更新が完了します。キャンバスは先に保存され、生成やエージェントの実行中は待つよう案内されます。',
    restart: '再起動して更新',
    later: '後で',
    status: (version: string) => `新しいバージョン ${version} の準備ができました`,
    region: 'アプリの更新',
  },
  'ko-KR': {
    title: (version: string) => `OpenDesign TV ${version} 준비 완료`,
    body: '다시 시작하면 업데이트가 완료됩니다. 캔버스는 먼저 저장되며, 생성이나 에이전트가 실행 중이면 기다리도록 안내합니다.',
    restart: '다시 시작하여 업데이트',
    later: '나중에',
    status: (version: string) => `새 버전 ${version} 준비 완료`,
    region: '앱 업데이트',
  },
} satisfies Record<Locale, unknown>;

export function updateReadyText(locale: string) {
  return text[locale as Locale] ?? text['en-US'];
}
