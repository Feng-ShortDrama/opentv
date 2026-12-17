import type { Locale } from './locale.ts';

// Project archive import failures that need their own explanation.
const multipleProjects: Record<Locale, string> = {
  'zh-CN': '压缩包里有多个项目文件夹，请每次只导入一个项目',
  'en-US': 'This archive contains more than one project folder. Import one project at a time.',
  'ja-JP': 'このアーカイブには複数のプロジェクトフォルダが含まれています。プロジェクトは 1 つずつインポートしてください。',
  'ko-KR': '이 압축 파일에는 프로젝트 폴더가 여러 개 있습니다. 프로젝트를 하나씩 가져오세요.',
};

export function multipleProjectsMessage(locale: Locale): string {
  return multipleProjects[locale] ?? multipleProjects['en-US'];
}
