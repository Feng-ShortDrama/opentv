import { templateMediaErrors } from '../../../shared/template-media-errors.ts';
import type { Locale } from './locale.ts';

const messages = {
  'en-US': { ...templateMediaErrors, missing: 'Template not found. Refresh and try again.' },
  'zh-CN': {
    missing: '未找到该模板，请刷新后重试',
    corrupt: '模板素材已损坏或格式不符，请替换素材。',
    large: '模板素材过大，单个文件不能超过 256 MB。',
    download: '模板素材下载或缓存失败，请检查链接、网络和磁盘空间后重试。',
  },
  'ja-JP': {
    missing: 'テンプレートが見つかりません。更新して再試行してください。',
    corrupt: 'テンプレートの素材が破損しているか、未対応の形式です。素材を差し替えてください。',
    large: 'テンプレートの素材は 1 ファイルあたり 256 MB までです。',
    download: 'テンプレートの素材を取得または保存できません。リンク、接続、空き容量を確認して再試行してください。',
  },
  'ko-KR': {
    missing: '템플릿을 찾지 못했습니다. 새로고침한 후 다시 시도하세요.',
    corrupt: '템플릿 미디어가 손상되었거나 지원되지 않는 형식입니다. 다른 파일로 교체하세요.',
    large: '템플릿 미디어 파일은 각각 256MB 이하여야 합니다.',
    download: '템플릿 미디어를 다운로드하거나 저장하지 못했습니다. 링크, 네트워크 연결, 디스크 공간을 확인한 후 다시 시도하세요.',
  },
};

export function templateMediaMessage(raw: string, locale: Locale) {
  if (/template\s+not\s+found/i.test(raw)) return messages[locale].missing;
  const key = (Object.keys(templateMediaErrors) as Array<keyof typeof templateMediaErrors>)
    .find(key => templateMediaErrors[key] === raw);
  return key && messages[locale][key];
}
