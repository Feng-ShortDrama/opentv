import { useAppStore, useI18n } from '../../store/useAppStore';
import type { LanguagePreference } from '../../i18n/locale';

const follow = { 'zh-CN': '跟随系统', 'en-US': 'System', 'ja-JP': 'システム設定', 'ko-KR': '시스템 설정' };
export function LanguageSelect({ compact = false }: { compact?: boolean }) {
  const choice = useAppStore(s => s.languagePreference);
  const locale = useAppStore(s => s.locale);
  const setLocale = useAppStore(s => s.setLocale);
  const t = useI18n();
  return <select aria-label={t.app.language} value={choice}
    className={compact ? 'tv-language' : 'otv-sc-select'}
    data-testid={compact ? 'locale-toggle-btn' : 'locale-setting'}
    onChange={e => setLocale(e.target.value as LanguagePreference)}>
    <option value="system">{follow[locale]}</option>
    <option value="zh-CN">简体中文</option>
    <option value="en-US">English</option>
    <option value="ja-JP">日本語</option>
    <option value="ko-KR">한국어</option>
  </select>;
}
