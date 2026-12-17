import type {
  LocalH3DoctorReport,
  LocalH3HardwareInfo,
  LocalH3RecommendationCode,
} from '../../../shared/types.ts';
import type { Locale } from './locale.ts';

export type LocalH3Locale = 'zh-CN' | 'en-US';

export interface LocalH3SpecRow {
  key: string;
  label: string;
  minimum: string;
  recommended?: string;
}

export interface LocalH3PlatformRequirement {
  platform: 'darwin' | 'win32' | 'linux';
  tabLabel: string;
  engine: string;
  rows: LocalH3SpecRow[];
  note?: string;
}

export interface LocalH3SystemRequirementsCopy {
  title: string;
  currentBadge: string;
  expandLabel: string;
  collapseLabel: string;
  columns: {
    item: string;
    minimum: string;
    recommended: string;
  };
  platforms: LocalH3PlatformRequirement[];
  cloudNote: string;
}

const LOCAL_H3_SYSTEM_REQUIREMENTS: Record<Locale, LocalH3SystemRequirementsCopy> = {
  'zh-CN': {
    title: '系统配置要求',
    currentBadge: '当前',
    expandLabel: '展开',
    collapseLabel: '收起',
    columns: {
      item: '配置项',
      minimum: '最低（可运行）',
      recommended: '推荐（流畅）',
    },
    platforms: [
      {
        platform: 'darwin',
        tabLabel: 'macOS',
        engine: '内置 Metal h3.c',
        rows: [
          { key: 'chip', label: '芯片', minimum: 'Apple Silicon（M 系列）', recommended: 'M3 / M4 / M5 Max' },
          { key: 'memory', label: '统一内存', minimum: '24 GB（SSD 流式加载）', recommended: '64 GB+（峰值 ~33–40 GB）' },
          { key: 'os', label: '系统版本', minimum: 'macOS 15+', recommended: 'macOS 15+' },
          { key: 'storage', label: '存储空间', minimum: '≥ 140 GB NVMe SSD（FL2VA 约 135 GB，支持外接 SSD）' },
          { key: 'engine', label: '推理引擎', minimum: '内置原生 Metal h3.c（无需安装外部客户端）' },
        ],
      },
      {
        platform: 'win32',
        tabLabel: 'Windows',
        engine: 'FreeVideo / ComfyUI',
        rows: [
          { key: 'gpu', label: '显卡', minimum: 'NVIDIA RTX 30 系+（SM 8.0+）', recommended: 'NVIDIA RTX 4090 / 5090' },
          { key: 'vram', label: '显存', minimum: '8 GB VRAM', recommended: '24–32 GB VRAM' },
          { key: 'ram', label: '系统内存', minimum: '16 GB RAM', recommended: '32–64 GB+ RAM' },
          { key: 'storage', label: '存储空间', minimum: '≥ 50 GB SSD（量化包）', recommended: '≥ 140 GB NVMe SSD（完整包）' },
          { key: 'engine', label: '推理引擎', minimum: 'FreeVideo 或已有 ComfyUI（127.0.0.1:8188）' },
        ],
      },
      {
        platform: 'linux',
        tabLabel: 'Linux / 远程',
        engine: 'ComfyUI / SGLang',
        rows: [
          { key: 'gpu', label: '显卡', minimum: 'NVIDIA（SM 8.0+）', recommended: '高显存单卡 / 多卡 GPU' },
          { key: 'vram', label: '显存', minimum: '8 GB VRAM', recommended: '24–80 GB（BF16 全精度需 2×80 GB）' },
          { key: 'ram', label: '系统内存', minimum: '32 GB RAM', recommended: '64–128 GB+ RAM' },
          { key: 'storage', label: '存储空间', minimum: '≥ 50 GB SSD', recommended: '≥ 140 GB NVMe SSD' },
          { key: 'engine', label: '推理引擎', minimum: 'ComfyUI（8188）或 SGLang（30000 / 8000）' },
        ],
      },
    ],
    cloudNote:
      '不满足本地条件（如 Intel Mac、16 GB Mac、RTX 20 系或无独显）可直接使用云端 minimax/h3-developer（约 $0.015/s）。',
  },
  'en-US': {
    title: 'System Requirements',
    currentBadge: 'Current',
    expandLabel: 'Show',
    collapseLabel: 'Hide',
    columns: {
      item: 'Component',
      minimum: 'Minimum',
      recommended: 'Recommended',
    },
    platforms: [
      {
        platform: 'darwin',
        tabLabel: 'macOS',
        engine: 'Bundled Metal h3.c',
        rows: [
          { key: 'chip', label: 'Chip', minimum: 'Apple Silicon (M-series)', recommended: 'M3 / M4 / M5 Max' },
          { key: 'memory', label: 'Unified RAM', minimum: '24 GB (SSD streaming)', recommended: '64 GB+ (~33–40 GB peak)' },
          { key: 'os', label: 'OS', minimum: 'macOS 15+', recommended: 'macOS 15+' },
          { key: 'storage', label: 'Storage', minimum: '≥ 140 GB NVMe SSD (FL2VA ~135 GB, external SSD supported)' },
          { key: 'engine', label: 'Engine', minimum: 'Bundled native Metal h3.c (no external app needed)' },
        ],
      },
      {
        platform: 'win32',
        tabLabel: 'Windows',
        engine: 'FreeVideo / ComfyUI',
        rows: [
          { key: 'gpu', label: 'GPU', minimum: 'NVIDIA RTX 30 series+ (SM 8.0+)', recommended: 'NVIDIA RTX 4090 / 5090' },
          { key: 'vram', label: 'VRAM', minimum: '8 GB VRAM', recommended: '24–32 GB VRAM' },
          { key: 'ram', label: 'System RAM', minimum: '16 GB RAM', recommended: '32–64 GB+ RAM' },
          { key: 'storage', label: 'Storage', minimum: '≥ 50 GB SSD (quantized)', recommended: '≥ 140 GB NVMe SSD (full)' },
          { key: 'engine', label: 'Engine', minimum: 'FreeVideo or existing ComfyUI (127.0.0.1:8188)' },
        ],
      },
      {
        platform: 'linux',
        tabLabel: 'Linux / Remote',
        engine: 'ComfyUI / SGLang',
        rows: [
          { key: 'gpu', label: 'GPU', minimum: 'NVIDIA (SM 8.0+)', recommended: 'High-VRAM single or multi-GPU' },
          { key: 'vram', label: 'VRAM', minimum: '8 GB VRAM', recommended: '24–80 GB (full BF16 needs 2×80 GB)' },
          { key: 'ram', label: 'System RAM', minimum: '32 GB RAM', recommended: '64–128 GB+ RAM' },
          { key: 'storage', label: 'Storage', minimum: '≥ 50 GB SSD', recommended: '≥ 140 GB NVMe SSD' },
          { key: 'engine', label: 'Engine', minimum: 'ComfyUI (8188) or SGLang (30000 / 8000)' },
        ],
      },
    ],
    cloudNote:
      'Below local specs (Intel Mac, 16 GB Mac, RTX 20 series, or no CUDA GPU)? Use cloud minimax/h3-developer (~$0.015/s).',
  },
  'ja-JP': {
    title: 'システム要件',
    currentBadge: '現在',
    expandLabel: '表示',
    collapseLabel: '折りたたむ',
    columns: {
      item: '項目',
      minimum: '最小（動作可能）',
      recommended: '推奨（快適）',
    },
    platforms: [
      {
        platform: 'darwin',
        tabLabel: 'macOS',
        engine: '内蔵 Metal h3.c',
        rows: [
          { key: 'chip', label: 'チップ', minimum: 'Apple Silicon（M シリーズ）', recommended: 'M3 / M4 / M5 Max' },
          { key: 'memory', label: 'ユニファイドメモリ', minimum: '24 GB（SSD ストリーミング）', recommended: '64 GB+（ピーク約 33–40 GB）' },
          { key: 'os', label: 'OS', minimum: 'macOS 15+', recommended: 'macOS 15+' },
          { key: 'storage', label: 'ストレージ', minimum: '140 GB 以上の NVMe SSD（FL2VA 約 135 GB・外付け SSD 対応）' },
          { key: 'engine', label: 'エンジン', minimum: '内蔵ネイティブ Metal h3.c（外部アプリ不要）' },
        ],
      },
      {
        platform: 'win32',
        tabLabel: 'Windows',
        engine: 'FreeVideo / ComfyUI',
        rows: [
          { key: 'gpu', label: 'GPU', minimum: 'NVIDIA RTX 30 系以降（SM 8.0+）', recommended: 'NVIDIA RTX 4090 / 5090' },
          { key: 'vram', label: 'VRAM', minimum: '8 GB VRAM', recommended: '24–32 GB VRAM' },
          { key: 'ram', label: 'システムメモリ', minimum: '16 GB RAM', recommended: '32–64 GB+ RAM' },
          { key: 'storage', label: 'ストレージ', minimum: '50 GB 以上 SSD（量子化版）', recommended: '140 GB 以上 NVMe SSD（完全版）' },
          { key: 'engine', label: 'エンジン', minimum: 'FreeVideo または既存 ComfyUI（127.0.0.1:8188）' },
        ],
      },
      {
        platform: 'linux',
        tabLabel: 'Linux / リモート',
        engine: 'ComfyUI / SGLang',
        rows: [
          { key: 'gpu', label: 'GPU', minimum: 'NVIDIA（SM 8.0+）', recommended: '大容量 VRAM GPU / マルチ GPU' },
          { key: 'vram', label: 'VRAM', minimum: '8 GB VRAM', recommended: '24–80 GB（BF16 フル精度は 2×80 GB）' },
          { key: 'ram', label: 'システムメモリ', minimum: '32 GB RAM', recommended: '64–128 GB+ RAM' },
          { key: 'storage', label: 'ストレージ', minimum: '50 GB 以上 SSD', recommended: '140 GB 以上 NVMe SSD' },
          { key: 'engine', label: 'エンジン', minimum: 'ComfyUI（8188）または SGLang（30000 / 8000）' },
        ],
      },
    ],
    cloudNote:
      'ローカル要件未満（Intel Mac、16 GB Mac、RTX 20 系、CUDA 非対応）ではクラウド版 minimax/h3-developer（約 $0.015/秒）を利用できます。',
  },
  'ko-KR': {
    title: '시스템 요구 사항',
    currentBadge: '현재',
    expandLabel: '펼치기',
    collapseLabel: '접기',
    columns: {
      item: '항목',
      minimum: '최소(실행 가능)',
      recommended: '권장(원활)',
    },
    platforms: [
      {
        platform: 'darwin',
        tabLabel: 'macOS',
        engine: '내장 Metal h3.c',
        rows: [
          { key: 'chip', label: '칩', minimum: 'Apple Silicon(M 시리즈)', recommended: 'M3 / M4 / M5 Max' },
          { key: 'memory', label: '통합 메모리', minimum: '24 GB(SSD 스트리밍)', recommended: '64 GB+(피크 약 33–40 GB)' },
          { key: 'os', label: 'OS', minimum: 'macOS 15+', recommended: 'macOS 15+' },
          { key: 'storage', label: '저장 공간', minimum: '140 GB 이상 NVMe SSD(FL2VA 약 135 GB, 외장 SSD 지원)' },
          { key: 'engine', label: '추론 엔진', minimum: '내장 네이티브 Metal h3.c(외부 앱 불필요)' },
        ],
      },
      {
        platform: 'win32',
        tabLabel: 'Windows',
        engine: 'FreeVideo / ComfyUI',
        rows: [
          { key: 'gpu', label: 'GPU', minimum: 'NVIDIA RTX 30 시리즈 이상(SM 8.0+)', recommended: 'NVIDIA RTX 4090 / 5090' },
          { key: 'vram', label: 'VRAM', minimum: '8 GB VRAM', recommended: '24–32 GB VRAM' },
          { key: 'ram', label: '시스템 메모리', minimum: '16 GB RAM', recommended: '32–64 GB+ RAM' },
          { key: 'storage', label: '저장 공간', minimum: '50 GB 이상 SSD(양자화)', recommended: '140 GB 이상 NVMe SSD(전체)' },
          { key: 'engine', label: '추론 엔진', minimum: 'FreeVideo 또는 기존 ComfyUI(127.0.0.1:8188)' },
        ],
      },
      {
        platform: 'linux',
        tabLabel: 'Linux / 원격',
        engine: 'ComfyUI / SGLang',
        rows: [
          { key: 'gpu', label: 'GPU', minimum: 'NVIDIA(SM 8.0+)', recommended: '대용량 VRAM GPU / 멀티 GPU' },
          { key: 'vram', label: 'VRAM', minimum: '8 GB VRAM', recommended: '24–80 GB(BF16 전체 정밀도는 2×80 GB)' },
          { key: 'ram', label: '시스템 메모리', minimum: '32 GB RAM', recommended: '64–128 GB+ RAM' },
          { key: 'storage', label: '저장 공간', minimum: '50 GB 이상 SSD', recommended: '140 GB 이상 NVMe SSD' },
          { key: 'engine', label: '추론 엔진', minimum: 'ComfyUI(8188) 또는 SGLang(30000 / 8000)' },
        ],
      },
    ],
    cloudNote:
      '로컬 최소 사양 미만(Intel Mac, 16 GB Mac, RTX 20 시리즈 또는 CUDA GPU 없음)인 경우 클라우드 minimax/h3-developer(약 $0.015/초)를 바로 사용할 수 있습니다.',
  },
};

export function getLocalH3SystemRequirementsCopy(locale?: string): LocalH3SystemRequirementsCopy {
  if (locale && locale in LOCAL_H3_SYSTEM_REQUIREMENTS) {
    return LOCAL_H3_SYSTEM_REQUIREMENTS[locale as Locale];
  }
  return LOCAL_H3_SYSTEM_REQUIREMENTS['en-US'];
}

const VALID_RECOMMENDATION_CODES = new Set<LocalH3RecommendationCode>([
  'nvidia_comfyui_running',
  'nvidia_sglang_running',
  'nvidia_freevideo_running',
  'nvidia_freevideo_recommended',
  'apple_comfyui_running',
  'apple_sglang_running',
  'apple_freevideo_running',
  'apple_h3c_os_unsupported',
  'apple_h3c_ready',
  'apple_h3c_low_disk',
  'apple_h3c_recommended',
  'running_service_detected',
  'hardware_below_threshold',
]);

function formatNvidiaName(gpuName?: string): string {
  if (!gpuName) return 'NVIDIA GPU';
  return /^nvidia\b/i.test(gpuName) ? gpuName : `NVIDIA ${gpuName}`;
}

export function resolveLocalH3RecommendationCode(
  report: LocalH3DoctorReport,
): LocalH3RecommendationCode {
  if (report.recommendationCode && VALID_RECOMMENDATION_CODES.has(report.recommendationCode)) {
    return report.recommendationCode;
  }

  const hw = report.hardware;
  const byEngine = new Map(report.services.map((s) => [s.engine, s]));
  const runningHttp = byEngine.get('freevideo')?.running
    ? byEngine.get('freevideo')
    : byEngine.get('comfyui')?.running
      ? byEngine.get('comfyui')
      : byEngine.get('sglang')?.running
        ? byEngine.get('sglang')
        : undefined;
  const h3cReady = byEngine.get('h3c')?.running ? byEngine.get('h3c') : undefined;
  const activeService = runningHttp ?? h3cReady;

  const computeCapNum = hw.computeCapability ? Number.parseFloat(hw.computeCapability) : 0;
  const hasStrongNvidia =
    hw.gpuVendor === 'nvidia' &&
    typeof hw.vramGb === 'number' &&
    hw.vramGb >= 8 &&
    computeCapNum >= 8.0;
  const hasStrongApple = hw.appleSilicon && hw.totalRamGb >= 24;

  if (hasStrongNvidia) {
    if (byEngine.get('comfyui')?.running) return 'nvidia_comfyui_running';
    if (byEngine.get('sglang')?.running) return 'nvidia_sglang_running';
    if (byEngine.get('freevideo')?.running) return 'nvidia_freevideo_running';
    return 'nvidia_freevideo_recommended';
  }
  if (hasStrongApple) {
    if (byEngine.get('comfyui')?.running) return 'apple_comfyui_running';
    if (byEngine.get('sglang')?.running) return 'apple_sglang_running';
    if (byEngine.get('freevideo')?.running) return 'apple_freevideo_running';
    if (byEngine.get('h3c')?.running) return 'apple_h3c_ready';
    const h3cService = byEngine.get('h3c');
    const isLowDisk = typeof h3cService?.lowDisk === 'boolean' ? h3cService.lowDisk : hw.freeDiskGb < 140;
    return isLowDisk ? 'apple_h3c_low_disk' : 'apple_h3c_recommended';
  }
  if (activeService || (report.canRunLocally && report.activeEngine)) {
    return 'running_service_detected';
  }
  return 'hardware_below_threshold';
}

export function formatLocalH3HardwareBadge(
  hardware: LocalH3HardwareInfo,
  locale: LocalH3Locale,
): string {
  const isZh = locale === 'zh-CN';
  if (hardware.gpuVendor === 'nvidia') {
    const vram =
      hardware.vramGb !== undefined
        ? ` · ${hardware.vramGb} GB ${isZh ? '显存' : 'VRAM'}`
        : '';
    const cap = hardware.computeCapability ? ` (SM ${hardware.computeCapability})` : '';
    return `${hardware.gpuName || 'NVIDIA GPU'}${vram}${cap}`;
  }
  if (hardware.appleSilicon) {
    return `${hardware.gpuName || 'Apple Silicon'} · ${hardware.totalRamGb} GB ${isZh ? '统一内存' : 'Unified RAM'}`;
  }
  return `${hardware.cpuModel || hardware.arch} · ${hardware.totalRamGb} GB ${isZh ? '内存' : 'RAM'}`;
}

export function formatLocalH3Summary(
  report: LocalH3DoctorReport,
  locale: LocalH3Locale,
): string {
  const isZh = locale === 'zh-CN';
  const hw = report.hardware;
  const code = resolveLocalH3RecommendationCode(report);

  const nvidiaName = formatNvidiaName(hw.gpuName);
  const nvidiaVram = hw.vramGb ?? '?';
  const nvidiaSm = hw.computeCapability ?? '?';
  const nvidiaDesc = isZh
    ? `${nvidiaName}（${nvidiaVram} GB 显存，SM ${nvidiaSm}）`
    : `${nvidiaName} (${nvidiaVram} GB VRAM, SM ${nvidiaSm})`;

  const appleName = hw.gpuName || 'Apple Silicon';
  const appleDesc = isZh
    ? `${appleName}（${hw.totalRamGb} GB 统一内存）`
    : `${appleName} (${hw.totalRamGb} GB unified RAM)`;

  switch (code) {
    case 'nvidia_comfyui_running':
      return isZh
        ? `已检测到 ${nvidiaDesc}，本机 ComfyUI 正在运行，可直接接入。`
        : `${nvidiaDesc} detected with ComfyUI already running — ready to connect.`;
    case 'nvidia_sglang_running':
      return isZh
        ? `已检测到 ${nvidiaDesc}，本机 SGLang 服务正在运行，可直接接入。`
        : `${nvidiaDesc} detected with SGLang server already running — ready to connect.`;
    case 'nvidia_freevideo_running':
      return isZh
        ? `已检测到 ${nvidiaDesc}，本机 FreeVideo 正在运行，可直接接入。`
        : `${nvidiaDesc} detected with FreeVideo already running — ready to connect.`;
    case 'nvidia_freevideo_recommended':
      return isZh
        ? `已检测到 ${nvidiaDesc}，满足本地 MiniMax H3 运行要求，推荐使用 FreeVideo。`
        : `${nvidiaDesc} meets local MiniMax H3 requirements. FreeVideo is recommended.`;
    case 'apple_comfyui_running':
      return isZh
        ? `已检测到 ${appleDesc}，本机 ComfyUI 正在运行，可直接接入。`
        : `${appleDesc} detected with ComfyUI running — ready to connect.`;
    case 'apple_sglang_running':
      return isZh
        ? `已检测到 ${appleDesc}，本机 SGLang 服务正在运行，可直接接入。`
        : `${appleDesc} detected with SGLang running — ready to connect.`;
    case 'apple_freevideo_running':
      return isZh
        ? `已检测到 ${appleDesc}，本机 FreeVideo 正在运行，可直接接入。`
        : `${appleDesc} detected with FreeVideo running — ready to connect.`;
    case 'apple_h3c_os_unsupported':
      return isZh
        ? '本地 h3.c 需要 macOS 15 或更高版本。请升级系统，或连接已启动的本地服务。'
        : 'Local h3.c requires macOS 15 or later. Upgrade macOS or connect to a running service.';
    case 'apple_h3c_ready':
      return isZh
        ? `已检测到 ${appleDesc}，原生 Metal h3.c 引擎与模型权重均已就绪，点击「一键接入本地服务」即可本地生成。`
        : `${appleDesc} with native Metal h3.c + weights ready — click Connect to generate locally.`;
    case 'apple_h3c_low_disk':
      return isZh
        ? `${appleDesc}支持原生 Metal h3.c 推理引擎。注意：MiniMax-H3 FL2VA 完整权重约需 135 GB 磁盘空间（当前剩余 ${hw.freeDiskGb} GB — 可选择外接 SSD 上的模型文件夹，或改用云端 MiniMax H3，$0.015/s）。`
        : `${appleDesc} supports native Metal h3.c. Note: MiniMax-H3 FL2VA weights require ~135 GB SSD (${hw.freeDiskGb} GB free — choose a model folder on an external SSD or cloud MiniMax H3 at $0.015/s).`;
    case 'apple_h3c_recommended':
      return isZh
        ? `${appleDesc}支持原生 Metal h3.c 推理引擎，推荐使用原生 Metal h3.c（无界面 C 命令行引擎，无需安装额外客户端）。`
        : `${appleDesc} supports native Metal h3.c. Native Metal h3.c (headless C binary, no external client app) is recommended.`;
    case 'running_service_detected': {
      const runningService = report.services.find((s) => s.running);
      const engine = report.activeEngine ?? runningService?.engine ?? report.recommendedEngine;
      const endpoint = report.activeEndpoint ?? runningService?.endpoint;
      return isZh
        ? `检测到正在运行的本地 ${engine} 服务${endpoint ? `（${endpoint}）` : ''}，可直接接入 OpenDesign TV。`
        : `Detected running local ${engine} service${endpoint ? ` at ${endpoint}` : ''}. Ready to connect to OpenDesign TV.`;
    }
    case 'hardware_below_threshold': {
      const hwDesc =
        hw.gpuVendor === 'nvidia'
          ? nvidiaDesc
          : hw.appleSilicon
            ? appleDesc
            : isZh
              ? `${hw.cpuModel || hw.arch}（${hw.totalRamGb} GB 内存，无 CUDA 显卡）`
              : `${hw.cpuModel || hw.arch} (${hw.totalRamGb} GB RAM, no CUDA GPU)`;
      return isZh
        ? `${hwDesc}暂未达到本地推荐运行门槛（需 NVIDIA >= 8 GB 显存 Compute 8.0+ 或 Apple Silicon >= 24 GB 统一内存），建议直接使用 OpenDesign TV 云端 MiniMax H3（minimax/h3-developer，$0.015/s）。`
        : `${hwDesc} is below the recommended local threshold (NVIDIA >= 8GB VRAM Compute 8.0+ or Apple Silicon >= 24GB unified RAM). Use OpenDesign TV cloud MiniMax H3 (minimax/h3-developer at $0.015/s) instead.`;
    }
  }
}
