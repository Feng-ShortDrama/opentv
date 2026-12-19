import type { Locale } from './locale.ts';

export const invalidScultaOutput: Record<Locale, (format: string) => string> = {
  'zh-CN': format => `Sculta 输出的 ${format} 文件格式无效，未保存。请检查 Sculta 版本后重试。`,
  'en-US': format => `Sculta produced an invalid ${format} file. Nothing was saved. Check your Sculta version and try again.`,
  'ja-JP': format => `Sculta が出力した ${format} ファイルの形式が無効なため保存されませんでした。Sculta のバージョンを確認して再試行してください。`,
  'ko-KR': format => `Sculta에서 출력한 ${format} 파일 형식이 잘못되어 저장되지 않았습니다. Sculta 버전을 확인하고 다시 시도하세요.`,
};
