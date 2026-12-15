import type { Locale } from '../../i18n/locale';
// Reference estimates from the approved mockup. Never use for settlement.
const featured = [
  {
    name: 'GPT-6.3 Astra Codex', slug: 'gpt-6-3-astra', icon: 'openai',
    unit: 'request',
    settings: [
      { label: 'Text reasoning', micros: null },
    ],
  },
  {
    name: 'Seedance 2.5', slug: 'doubao-seedance-2-5-260628', icon: 'seedance',
    unit: 'clip',
    settings: [
      { label: '720p · 5s · reference video', micros: 691200 },
    ],
  },
  {
    name: 'MAGI-2', slug: 'magi-2', icon: 'magi',
    unit: 'clip',
    settings: [
      { label: '1080p · 5s · native audio', micros: 400000 },
      { label: '1080p · 4s · native audio', micros: 320000 },
    ],
  },
  {
    name: 'HappyWan', slug: 'happywan', icon: 'happywan',
    unit: 'clip',
    settings: [
      { label: '720p · 5s minimum', micros: 412565 },
      { label: '480p · 5s minimum', micros: 206280 },
      { label: '1080p · 5s minimum', micros: 825125 },
    ],
  },
  {
    name: 'Kling 4.5', slug: 'kling-4-5-preview', icon: 'kling',
    unit: 'clip',
    settings: [
      { label: '480p · 5s', micros: 278000 },
      { label: '1080p · 5s', micros: 1041500 },
    ],
  },
  {
    name: 'Nano Banana 3', slug: 'nano-banana-3', icon: 'nano',
    unit: 'image',
    settings: [
      { label: '1K · generation or edit', micros: 33600 },
      { label: '2K · generation or edit', micros: 50400 },
      { label: '4K · generation or edit', micros: 113000 },
      { label: '8K · generation or edit', micros: 340200 },
    ],
  },
  {
    name: 'GPT Image 2.6', slug: 'gpt-image-2-6-flare', icon: 'openai',
    unit: 'image',
    settings: [
      { label: 'medium · generate', micros: 14536 },
      { label: 'medium · edit', micros: 40136 },
      { label: 'low · generate', micros: 8704 },
      { label: 'low · edit', micros: 34304 },
      { label: 'high · generate', micros: 46144 },
      { label: 'high · edit', micros: 71744 },
    ],
  },
  {
    name: 'Seedream 5.5', slug: 'seedream-5-5', icon: 'seedance',
    unit: 'image',
    settings: [
      { label: '1K · 1:1', micros: 20000 },
      { label: '2K · 1:1', micros: 35000 },
    ],
  },
];

// Public Go reference prices, not a list of account entitlements.
// The signed-in media catalog uses opendesign:<id>, different from AtlasCloud.
const more = [
  ['Seedance 2.5 Flash', 'doubao-seedance-2-5-flash-261115', 'seedance', 'clip', '720p · 5s · no video input', 756000],
  ['Seedance 2.0', 'doubao-seedance-2-0-260128', 'seedance', 'clip', '720p · 5s · no video input', 756000],
  ['Wan 2.7', 'wan-2-7', 'happywan', 'clip', '720p · 5s', 500000],
  ['GPT Image 2.6 Sunburst', 'gpt-image-2-6-sunburst', 'openai', 'image', '1K · medium · generate', 14536],
  ['GPT Image 2.0', 'gpt-image-2', 'openai', 'image', 'Medium · generate', 56000],
  ['Nano Banana 2', 'nano-banana-2', 'nano', 'image', '1K · generation or edit', 80000],
  ['Nano Banana 2 Lite', 'nano-banana-2-lite', 'nano', 'image', 'Standard', 42000],
  ['Seedream 5.0', 'seedream-5', 'seedance', 'image', 'Standard', 35000],
  ['Seedream 5.0 Flash', 'seedream-5-0-flash', 'seedance', 'image', 'Standard', 18000],
  ['Seedream 5.0 Pro', 'seedream-5-0-pro', 'seedance', 'image', '≤ 2.36 MP', 67500],
] as const;

export const rates = [
  ...featured.map(m => ({ ...m, featured: true })),
  ...more.map(([name, slug, icon, unit, label, micros]) =>
    ({ name, slug, icon, unit, settings: [{ label, micros }], featured: false })),
];

const specs: Record<string, string[]> = {
  'text reasoning': ['文本推理','テキスト推論','텍스트 추론'],
  'generation or edit': ['生成或编辑','生成または編集','생성 또는 편집'],
  'reference video': ['有参考视频','参照動画あり','참조 영상 있음'],
  'no video input': ['无视频输入','動画入力なし','영상 입력 없음'],
  'native audio': ['含原生音频','音声付き','오디오 포함'],
  '5s minimum': ['5 秒起','最短5秒','최소 5초'],
  medium: ['中画质','中画質','중간 화질'], generate: ['文生图','テキストから生成','텍스트로 생성'],
  standard: ['标准','標準','표준'],
};

export function localizedSpec(label: string, locale: Locale) {
  if (locale === 'en-US') return label;
  const index = { 'zh-CN': 0, 'ja-JP': 1, 'ko-KR': 2 }[locale];
  return label.split(' · ').map(part => specs[part.toLowerCase()]?.[index] ??
    part.replace(/^(\d+)s$/, locale === 'ko-KR' ? '$1초' : '$1秒')).join(' · ');
}
