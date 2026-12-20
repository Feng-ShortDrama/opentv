export const VIDEO_DURATIONS = {
  happywan: Array.from({ length: 44 }, (_, i) => i + 2),
  seedanceMini: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  seedance30: Array.from({ length: 27 }, (_, i) => i + 4),
} as const;
export function videoDurationCapabilities(durations: readonly number[]) {
  return { durations: [...durations], defaultDuration: 5 };
}
