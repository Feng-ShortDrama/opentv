import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { findExecutable, pathCandidates } from '../executables.ts';
import { REPO_ROOT } from '../paths.ts';

const execFileAsync = promisify(execFile);

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.bmp',
  '.gif',
  '.avif',
]);

export interface MediaToolStatus {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  ffmpegPath?: string;
  ffprobePath?: string;
}

export interface MediaProbeResult {
  durationSec: number;
  width: number;
  height: number;
  hasAudio: boolean;
  hasVideo: boolean;
  videoCodec?: string;
  audioCodec?: string;
  fps?: number;
  sizeBytes?: number;
}

export interface StitchClipInput {
  path: string;
  durationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  volume?: number;
  speed?: number;
  muted?: boolean;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  filterPreset?: string;
  transitionIn?: string;
  transitionDurationSec?: number;
}

export interface StitchAudioInput {
  path: string;
  role?: 'voiceover' | 'bgm' | 'sfx';
  startSec?: number;
  clipIndex?: number;
  volume?: number;
  loop?: boolean;
  trimStartSec?: number;
  durationSec?: number;
  muted?: boolean;
}

export interface SubtitleCue {
  startSec: number;
  endSec: number;
  text: string;
}

export interface StitchOptions {
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
  clips: StitchClipInput[];
  audioTracks?: StitchAudioInput[];
  outputPath: string;
  width?: number;
  height?: number;
  fps?: number;
  subtitlesSrt?: string;
  subtitles?: SubtitleCue[];
  keepClipAudio?: boolean;
}

export interface StitchResult {
  outputPath: string;
  srtPath?: string;
  durationSec: number;
  width: number;
  height: number;
  sizeBytes: number;
  hasAudio: boolean;
}

function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds);
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function buildSrtFromCues(cues: SubtitleCue[]): string {
  return cues
    .filter((c) => c.text && c.text.trim().length > 0)
    .map((cue, idx) => {
      const start = formatSrtTimestamp(cue.startSec);
      const end = formatSrtTimestamp(Math.max(cue.startSec + 0.5, cue.endSec));
      return `${idx + 1}\n${start} --> ${end}\n${cue.text.trim()}\n`;
    })
    .join('\n');
}

export function buildSrtFromShots(
  shots: Array<{ dialogue?: string; scene?: string; durationSec?: number }>,
  clipDurations: number[] = [],
): string {
  const cues: SubtitleCue[] = [];
  let cursor = 0;
  for (let i = 0; i < shots.length; i++) {
    const shot = shots[i];
    const dur = Math.max(
      0.5,
      clipDurations[i] ?? shot.durationSec ?? 5,
    );
    const text = (shot.dialogue || shot.scene || '').trim();
    if (text) {
      cues.push({
        startSec: cursor,
        endSec: cursor + Math.max(0.8, dur - 0.15),
        text,
      });
    }
    cursor += dur;
  }
  return buildSrtFromCues(cues);
}

let cachedBinaryPaths: { ffmpeg?: string; ffprobe?: string } | null = null;

export async function resolveMediaBinaries(): Promise<{
  ffmpeg?: string;
  ffprobe?: string;
}> {
  if (cachedBinaryPaths) {
    return cachedBinaryPaths;
  }
  const windows = process.platform === 'win32';
  const ext = windows ? '.exe' : '';
  const standardDirs = windows ? [] : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'];
  const candidates = (name: string, sibling?: string) => [
    ...(import.meta.url.endsWith('.mjs') ? [path.join(REPO_ROOT, 'media', name + ext)] : []),
    sibling,
    ...standardDirs.map(dir => path.join(dir, name)),
    ...pathCandidates([name + ext]),
  ];
  const ffmpeg = await findExecutable([process.env.FFMPEG_PATH, ...candidates('ffmpeg')]);
  const sibling = ffmpeg && path.join(path.dirname(ffmpeg), 'ffprobe' + ext);
  const ffprobe = await findExecutable([process.env.FFPROBE_PATH, ...candidates('ffprobe', sibling)]);
  cachedBinaryPaths = { ffmpeg, ffprobe };
  return cachedBinaryPaths;
}

export async function getMediaToolStatus(): Promise<MediaToolStatus> {
  const { ffmpeg, ffprobe } = await resolveMediaBinaries();
  return {
    ffmpegAvailable: Boolean(ffmpeg),
    ffprobeAvailable: Boolean(ffprobe),
    ffmpegPath: ffmpeg,
    ffprobePath: ffprobe,
  };
}

function parseFrameRate(raw?: string): number | undefined {
  if (!raw) return undefined;
  const parts = raw.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Number((num / den).toFixed(2));
    }
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export async function probeMedia(filePath: string, signal?: AbortSignal): Promise<MediaProbeResult> {
  const { ffprobe } = await resolveMediaBinaries();
  if (!ffprobe) {
    throw new Error('ffprobe binary not found; set FFPROBE_PATH or install ffmpeg');
  }
  const fileStat = await stat(filePath);
  const ext = path.extname(filePath).toLowerCase();

  const { stdout } = await execFileAsync(
    ffprobe,
    [
      '-v',
      'quiet',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath,
    ],
    { signal, timeout: 15000, maxBuffer: 4 * 1024 * 1024 },
  );

  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      avg_frame_rate?: string;
      r_frame_rate?: string;
      duration?: string;
    }>;
  };

  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');

  const rawDuration =
    Number(parsed.format?.duration) ||
    Number(videoStream?.duration) ||
    Number(audioStream?.duration) ||
    0;

  const isStaticImage = IMAGE_EXTENSIONS.has(ext);
  const durationSec = isStaticImage
    ? 0
    : Number.isFinite(rawDuration)
      ? Number(rawDuration.toFixed(3))
      : 0;

  return {
    durationSec,
    width: videoStream?.width ?? 0,
    height: videoStream?.height ?? 0,
    hasAudio: Boolean(audioStream),
    hasVideo: Boolean(videoStream),
    videoCodec: videoStream?.codec_name,
    audioCodec: audioStream?.codec_name,
    fps: parseFrameRate(videoStream?.avg_frame_rate ?? videoStream?.r_frame_rate),
    sizeBytes: fileStat.size,
  };
}

async function runFfmpeg(ffmpegBin: string, args: string[], timeout = 300_000, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const running = execFileAsync(ffmpegBin, args, { timeout, maxBuffer: 16 * 1024 * 1024 });
  // execFile's built-in abort rejects before exit. Wait for close before
  // cleaning temporary files or letting the next writer use the same output.
  const abort = () => running.child.kill('SIGKILL');
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const { stdout } = await running;
    signal?.throwIfAborted();
    return stdout;
  } catch (error) {
    signal?.throwIfAborted();
    const err = error as Error & { stderr?: string };
    const stderrTail = err.stderr ? err.stderr.slice(-1200) : err.message;
    throw new Error(`FFmpeg failed: ${stderrTail}`);
  } finally {
    signal?.removeEventListener('abort', abort);
  }
}

const encoders = new Map<string, Promise<string>>();

async function probeEncoder(ffmpeg: string): Promise<string> {
  const stdout = await runFfmpeg(ffmpeg, ['-hide_banner', '-encoders'], 15_000);
  if (/\blibx264\b/.test(stdout)) return 'libx264';
  if (/\blibopenh264\b/.test(stdout)) return 'libopenh264';
  throw new Error('FFmpeg needs libopenh264 or libx264 to export H.264 video');
}

export async function videoEncoderArgs(ffmpeg: string, width: number, height: number, fps: number): Promise<string[]> {
  if (![width, height].every(n => Number.isSafeInteger(n) && n > 0) || !Number.isFinite(fps) || fps <= 0) {
    throw new Error('Expected positive integer width and height and a positive finite frame rate');
  }
  // Share concurrent probes, but allow a retry after a timeout or transient failure.
  let probe = encoders.get(ffmpeg);
  if (!probe) {
    probe = probeEncoder(ffmpeg).catch(error => {
      encoders.delete(ffmpeg);
      throw error;
    });
    encoders.set(ffmpeg, probe);
  }
  const encoder = await probe;
  if (encoder === 'libx264') return ['-c:v', encoder, '-preset', 'fast', '-crf', '20'];
  const bitrate = Math.min(50_000_000, Math.max(500_000, Math.round(width * height * fps * 0.15)));
  return ['-c:v', encoder, '-b:v', String(bitrate)];
}

const VALID_XFADE_TRANSITIONS = new Set([
  'fade',
  'dissolve',
  'wipeleft',
  'wiperight',
  'slideleft',
]);

function resolveFilterPreset(preset?: string): string | null {
  switch (preset) {
    case 'noir':
      return 'hue=s=0,eq=contrast=1.15';
    case 'cinema':
      return 'eq=contrast=1.08:saturation=0.92';
    case 'warm':
      return 'colorbalance=rs=.08:gs=.02:bs=-.08';
    case 'cool':
      return 'colorbalance=rs=-.08:gs=.02:bs=.10';
    case 'vivid':
      return 'eq=contrast=1.08:saturation=1.28';
    default:
      return null;
  }
}

function buildClipVideoFilter(
  clip: StitchClipInput,
  width: number,
  height: number,
  fps: number,
  speed: number,
  isImage: boolean,
): string {
  const parts: string[] = [
    `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`,
  ];
  const presetFilter = resolveFilterPreset(clip.filterPreset);
  if (presetFilter) {
    parts.push(presetFilter);
  }
  const eqParams: string[] = [];
  if (clip.brightness !== undefined && Number.isFinite(clip.brightness) && clip.brightness !== 0) {
    eqParams.push(`brightness=${Math.max(-1, Math.min(1, clip.brightness)).toFixed(3)}`);
  }
  if (clip.contrast !== undefined && Number.isFinite(clip.contrast) && clip.contrast !== 1) {
    eqParams.push(`contrast=${Math.max(0, Math.min(3, clip.contrast)).toFixed(3)}`);
  }
  if (clip.saturation !== undefined && Number.isFinite(clip.saturation) && clip.saturation !== 1) {
    eqParams.push(`saturation=${Math.max(0, Math.min(3, clip.saturation)).toFixed(3)}`);
  }
  if (eqParams.length > 0) {
    parts.push(`eq=${eqParams.join(':')}`);
  }
  if (!isImage && speed !== 1) {
    parts.push(`setpts=PTS/${speed.toFixed(4)}`);
  }
  parts.push(`fps=${fps}`, 'format=yuv420p');
  return parts.join(',');
}

export async function stitchClips(options: StitchOptions): Promise<StitchResult> {
  options.signal?.throwIfAborted();
  if (!options.clips || options.clips.length === 0) {
    throw new Error('stitchClips requires at least one input clip');
  }

  const { ffmpeg } = await resolveMediaBinaries();
  if (!ffmpeg) {
    throw new Error('ffmpeg binary not found; set FFMPEG_PATH or install ffmpeg');
  }

  const encode = (args: string[]) => runFfmpeg(ffmpeg, args, undefined, options.signal);
  const width = options.width ?? 1080;
  const height = options.height ?? 1920;
  const fps = options.fps ?? 24;
  const keepClipAudio = options.keepClipAudio ?? true;
  const videoArgs = await videoEncoderArgs(ffmpeg, width, height, fps);

  await mkdir(path.dirname(options.outputPath), { recursive: true });
  // Stage on the destination filesystem so publishing never copies a partial movie.
  const tempDir = await mkdtemp(path.join(path.dirname(options.outputPath), '.opentv-stitch-'));
  const stagedMovie = path.join(tempDir, 'final.mp4');
  const srtPath = path.join(tempDir, 'subtitles.srt');

  try {
    const normalizedPaths: string[] = [];

    for (let i = 0; i < options.clips.length; i++) {
      options.signal?.throwIfAborted();
      options.onProgress?.(30 + Math.floor(45 * i / options.clips.length));
      const clip = options.clips[i];
      const absClipPath = path.resolve(clip.path);
      const ext = path.extname(absClipPath).toLowerCase();
      const isImage = IMAGE_EXTENSIONS.has(ext);
      const segPath = path.join(tempDir, `seg-${String(i).padStart(3, '0')}.mp4`);

      if (isImage) {
        const segDur = Math.max(0.5, clip.durationSec ?? 3);
        const imageVf = buildClipVideoFilter(clip, width, height, fps, 1, true);
        await encode([
          '-y',
          '-loop',
          '1',
          '-t',
          String(segDur),
          '-i',
          absClipPath,
          '-f',
          'lavfi',
          '-t',
          String(segDur),
          '-i',
          'anullsrc=channel_layout=stereo:sample_rate=44100',
          '-vf',
          imageVf,
          ...videoArgs,
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-ar',
          '44100',
          '-ac',
          '2',
          '-shortest',
          segPath,
        ]);
        normalizedPaths.push(segPath);
        continue;
      }

      const probe = await probeMedia(absClipPath, options.signal);
      if (!probe.hasVideo) {
        throw new Error(`Input clip has no video stream: ${absClipPath}`);
      }

      const speed =
        clip.speed !== undefined && Number.isFinite(clip.speed)
          ? Math.max(0.5, Math.min(2.0, clip.speed))
          : 1;
      const vf = buildClipVideoFilter(clip, width, height, fps, speed, false);

      const args: string[] = ['-y'];
      if (clip.trimStartSec !== undefined && clip.trimStartSec > 0) {
        args.push('-ss', String(clip.trimStartSec));
      }
      const hasTrimRange = clip.trimEndSec !== undefined && clip.trimEndSec > 0;
      const trimSourceDur = hasTrimRange
        ? Math.max(0.2, clip.trimEndSec! - (clip.trimStartSec ?? 0))
        : undefined;
      if (trimSourceDur !== undefined) {
        args.push('-t', String(trimSourceDur));
      }
      args.push('-i', absClipPath);

      const useOriginalAudio = keepClipAudio && probe.hasAudio && clip.muted !== true;
      if (!useOriginalAudio) {
        const rawSourceDur =
          trimSourceDur !== undefined
            ? trimSourceDur
            : clip.durationSec !== undefined && clip.durationSec > 0
              ? clip.durationSec * speed
              : probe.durationSec > 0
                ? probe.durationSec
                : 5;
        const silentDur = Math.max(0.5, rawSourceDur / speed);
        args.push(
          '-f',
          'lavfi',
          '-t',
          String(silentDur),
          '-i',
          'anullsrc=channel_layout=stereo:sample_rate=44100',
        );
      }

      if (trimSourceDur === undefined && clip.durationSec !== undefined && clip.durationSec > 0) {
        args.push('-t', String(clip.durationSec));
      }

      args.push('-vf', vf);

      if (useOriginalAudio) {
        const afParts: string[] = [];
        if (speed !== 1) {
          afParts.push(`atempo=${speed.toFixed(4)}`);
        }
        const clipVol = clip.volume ?? 1;
        if (clipVol !== 1) {
          afParts.push(`volume=${Math.max(0, clipVol)}`);
        }
        if (afParts.length > 0) {
          args.push('-af', afParts.join(','));
        }
        args.push('-map', '0:v:0', '-map', '0:a:0');
      } else {
        args.push('-map', '0:v:0', '-map', '1:a:0', '-shortest');
      }

      args.push(
        ...videoArgs,
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ar',
        '44100',
        '-ac',
        '2',
        segPath,
      );

      await encode(args);
      normalizedPaths.push(segPath);
    }

    options.onProgress?.(75);
    const hasTransitions =
      normalizedPaths.length >= 2 &&
      options.clips
        .slice(1)
        .some((c) => Boolean(c.transitionIn && VALID_XFADE_TRANSITIONS.has(c.transitionIn)));

    const stitchedVideoPath = path.join(tempDir, 'stitched-video.mp4');
    let xfadeSucceeded = false;

    if (hasTransitions) {
      try {
        const segDurations: number[] = [];
        for (let i = 0; i < normalizedPaths.length; i++) {
          const segProbe = await probeMedia(normalizedPaths[i]);
          segDurations.push(Math.max(0.4, segProbe.durationSec || options.clips[i]?.durationSec || 3));
        }

        const xfadeArgs: string[] = ['-y'];
        for (const p of normalizedPaths) {
          xfadeArgs.push('-i', p);
        }

        const filterSteps: string[] = [];
        let currentV = '[0:v]';
        let currentA = '[0:a]';
        let currentDur = segDurations[0];

        for (let i = 1; i < normalizedPaths.length; i++) {
          const clip = options.clips[i];
          const tType =
            clip?.transitionIn && VALID_XFADE_TRANSITIONS.has(clip.transitionIn)
              ? clip.transitionIn
              : null;
          const outV = i === normalizedPaths.length - 1 ? '[vout]' : `[vx${i}]`;
          const outA = i === normalizedPaths.length - 1 ? '[aout]' : `[ax${i}]`;

          if (tType) {
            const reqDur = clip?.transitionDurationSec ?? 0.5;
            const transDur = Math.max(
              0.1,
              Math.min(reqDur, currentDur * 0.45, segDurations[i] * 0.45),
            );
            if (currentDur > transDur + 0.05 && segDurations[i] > transDur + 0.05) {
              const offset = Math.max(0, Number((currentDur - transDur).toFixed(3)));
              filterSteps.push(
                `${currentV}[${i}:v]xfade=transition=${tType}:duration=${transDur.toFixed(3)}:offset=${offset}${outV}`,
              );
              filterSteps.push(
                `${currentA}[${i}:a]acrossfade=d=${transDur.toFixed(3)}:c1=tri:c2=tri${outA}`,
              );
              currentDur = currentDur + segDurations[i] - transDur;
            } else {
              filterSteps.push(`${currentV}[${i}:v]concat=n=2:v=1:a=0${outV}`);
              filterSteps.push(`${currentA}[${i}:a]concat=n=2:v=0:a=1${outA}`);
              currentDur = currentDur + segDurations[i];
            }
          } else {
            filterSteps.push(`${currentV}[${i}:v]concat=n=2:v=1:a=0${outV}`);
            filterSteps.push(`${currentA}[${i}:a]concat=n=2:v=0:a=1${outA}`);
            currentDur = currentDur + segDurations[i];
          }

          currentV = outV;
          currentA = outA;
        }

        xfadeArgs.push(
          '-filter_complex',
          filterSteps.join(';'),
          '-map',
          '[vout]',
          '-map',
          '[aout]',
          ...videoArgs,
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-ar',
          '44100',
          '-ac',
          '2',
          '-movflags',
          '+faststart',
          stitchedVideoPath,
        );
        await runFfmpeg(ffmpeg, xfadeArgs);
        xfadeSucceeded = true;
      } catch {
        xfadeSucceeded = false;
      }
    }

    if (!xfadeSucceeded) {
      const concatListPath = path.join(tempDir, 'concat.txt');
      const concatContent = normalizedPaths
        .map((p) => `file '${p.replace(/'/g, "'\\''")}'`)
        .join('\n');
      await writeFile(concatListPath, concatContent, 'utf8');

      await runFfmpeg(ffmpeg, [
        '-y',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        concatListPath,
        '-c',
        'copy',
        '-movflags',
        '+faststart',
        stitchedVideoPath,
      ]);
    }

    const audioTracks = (options.audioTracks ?? []).filter(
      (a) => a.muted !== true && existsSync(a.path),
    );
    const hasExtraAudio = audioTracks.length > 0;
    const resolvedSrt =
      options.subtitlesSrt?.trim() ||
      (options.subtitles?.length ? buildSrtFromCues(options.subtitles) : '');
    const hasSubtitles = resolvedSrt.length > 0;

    let currentVideoPath = stitchedVideoPath;
    let savedSrtPath: string | undefined;

    if (hasExtraAudio) {
      const mixedPath = path.join(tempDir, 'mixed.mp4');
      const stitchedProbe = await probeMedia(stitchedVideoPath, options.signal);
      const totalVideoDur = Math.max(1, stitchedProbe.durationSec || 5);

      const mixArgs: string[] = ['-y', '-i', stitchedVideoPath];
      const filterParts: string[] = [];
      const audioInputsForMix: string[] = ['[0:a]'];

      for (let idx = 0; idx < audioTracks.length; idx++) {
        const track = audioTracks[idx];
        const inputIndex = idx + 1;
        if (track.loop) {
          mixArgs.push('-stream_loop', '-1');
        }
        mixArgs.push('-i', path.resolve(track.path));

        const defaultVol = track.role === 'bgm' ? 0.25 : 1.0;
        const vol = track.volume ?? defaultVol;
        const delayMs = Math.max(0, Math.round((track.startSec ?? 0) * 1000));
        const label = `[a${inputIndex}]`;

        const chain: string[] = [
          'aformat=sample_rates=44100:channel_layouts=stereo',
        ];
        const hasTrimStart = track.trimStartSec !== undefined && track.trimStartSec > 0;
        const hasTrimDur = track.durationSec !== undefined && track.durationSec > 0;
        if (hasTrimStart || hasTrimDur) {
          const trimArgs: string[] = [];
          if (hasTrimStart) trimArgs.push(`start=${track.trimStartSec}`);
          if (hasTrimDur) trimArgs.push(`duration=${track.durationSec}`);
          chain.push(`atrim=${trimArgs.join(':')},asetpts=PTS-STARTPTS`);
        }
        chain.push(`volume=${vol}`);
        if (delayMs > 0) {
          chain.push(`adelay=${delayMs}|${delayMs}`);
        }
        if (track.loop) {
          chain.push(`atrim=0:${totalVideoDur}`);
        }
        filterParts.push(`[${inputIndex}:a]${chain.join(',')}${label}`);
        audioInputsForMix.push(label);
      }

      filterParts.push(
        `${audioInputsForMix.join('')}amix=inputs=${audioInputsForMix.length}:duration=first:dropout_transition=2:normalize=0[aout]`,
      );

      mixArgs.push(
        '-filter_complex',
        filterParts.join(';'),
        '-map',
        '0:v:0',
        '-map',
        '[aout]',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ar',
        '44100',
        '-ac',
        '2',
        '-shortest',
        '-movflags',
        '+faststart',
        mixedPath,
      );

      await encode(mixArgs);
      currentVideoPath = mixedPath;
    }

    options.signal?.throwIfAborted();
    options.onProgress?.(85);
    if (hasSubtitles && resolvedSrt) {
      await writeFile(srtPath, resolvedSrt, 'utf8');
      const sidecarSrtPath = options.outputPath.replace(/\.mp4$/i, '.srt');
      if (sidecarSrtPath !== options.outputPath) {
        savedSrtPath = sidecarSrtPath;
      }
      const subPath = path.join(tempDir, 'subtitled.mp4');
      try {
        await encode([
          '-y',
          '-i',
          currentVideoPath,
          '-i',
          srtPath,
          '-map',
          '0:v:0',
          '-map',
          '0:a:0',
          '-map',
          '1:0',
          '-c:v',
          'copy',
          '-c:a',
          'copy',
          '-c:s',
          'mov_text',
          '-metadata:s:s:0',
          'language=zho',
          '-movflags',
          '+faststart',
          subPath,
        ]);
        currentVideoPath = subPath;
      } catch {
        options.signal?.throwIfAborted();
        // Fallback silently to non-subtitled MP4 if mov_text muxing fails
      }
    }

    // Commit the final output without interrupting the destination write.
    options.signal?.throwIfAborted();
    options.onProgress?.(95);
    await encode([
      '-y',
      '-i',
      currentVideoPath,
      '-map',
      '0',
      '-c',
      'copy',
      '-movflags',
      '+faststart',
      stagedMovie,
    ]);

    const finalProbe = await probeMedia(stagedMovie, options.signal);
    const backup = path.join(tempDir, 'previous.srt');
    let hadSidecar = false;
    if (savedSrtPath) {
      try {
        await copyFile(savedSrtPath, backup);
        hadSidecar = true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    options.signal?.throwIfAborted();
    if (savedSrtPath) await rename(srtPath, savedSrtPath);
    try {
      options.signal?.throwIfAborted();
      await rename(stagedMovie, options.outputPath);
    } catch (error) {
      if (savedSrtPath) {
        if (hadSidecar) await rename(backup, savedSrtPath);
        else await rm(savedSrtPath, { force: true });
      }
      throw error;
    }
    return {
      outputPath: options.outputPath,
      ...(savedSrtPath ? { srtPath: savedSrtPath } : {}),
      durationSec: finalProbe.durationSec,
      width: finalProbe.width || width,
      height: finalProbe.height || height,
      sizeBytes: finalProbe.sizeBytes ?? 0,
      hasAudio: finalProbe.hasAudio,
    };
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

export async function alignSequentialAudioTracks(
  clips: StitchClipInput[],
  tracks: StitchAudioInput[],
  signal?: AbortSignal,
): Promise<StitchAudioInput[]> {
  if (tracks.length === 0) return [];

  const clipStartTimes: number[] = [];
  let cursor = 0;
  for (const clip of clips) {
    signal?.throwIfAborted();
    clipStartTimes.push(Number(cursor.toFixed(3)));
    let dur = clip.durationSec;
    if (!dur || dur <= 0) {
      const ext = path.extname(clip.path).toLowerCase();
      if (IMAGE_EXTENSIONS.has(ext)) {
        dur = 3;
      } else {
        try {
          const probe = await probeMedia(clip.path);
          dur = probe.durationSec > 0 ? probe.durationSec : 5;
        } catch {
          dur = 5;
        }
      }
    }
    if (clip.trimStartSec !== undefined && clip.trimEndSec !== undefined) {
      dur = Math.max(0.2, clip.trimEndSec - clip.trimStartSec);
    }
    cursor += dur;
  }

  let voiceoverIdx = 0;
  let nextVoiceoverSec = 0;
  let sfxIdx = 0;
  const aligned: StitchAudioInput[] = [];

  for (const track of tracks) {
    signal?.throwIfAborted();
    if (track.startSec !== undefined) {
      aligned.push(track);
      continue;
    }

    if (track.role === 'bgm') {
      aligned.push({
        ...track,
        startSec: 0,
        volume: track.volume ?? 0.25,
        loop: track.loop ?? true,
      });
      continue;
    }

    if (track.role === 'sfx') {
      const mappedStart =
        track.clipIndex !== undefined ? clipStartTimes[track.clipIndex] : undefined;
      const startSec = mappedStart ?? clipStartTimes[sfxIdx] ?? nextVoiceoverSec;
      sfxIdx = track.clipIndex !== undefined ? Math.max(sfxIdx, track.clipIndex + 1) : sfxIdx + 1;
      aligned.push({
        ...track,
        startSec: Number(startSec.toFixed(3)),
        volume: track.volume ?? 0.8,
      });
      continue;
    }

    const mappedStart =
      track.clipIndex !== undefined ? clipStartTimes[track.clipIndex] : undefined;
    const slotStart = mappedStart ?? clipStartTimes[voiceoverIdx] ?? nextVoiceoverSec;
    const startSec = Math.max(nextVoiceoverSec, slotStart);
    let audioDur = 3;
    try {
      const probe = await probeMedia(track.path);
      if (probe.durationSec > 0) {
        audioDur = probe.durationSec;
      }
    } catch {
      // Keep default duration fallback
    }
    nextVoiceoverSec = startSec + Math.max(0.5, audioDur);
    voiceoverIdx =
      track.clipIndex !== undefined ? Math.max(voiceoverIdx, track.clipIndex + 1) : voiceoverIdx + 1;

    aligned.push({
      ...track,
      startSec: Number(startSec.toFixed(3)),
      volume: track.volume ?? 1.0,
    });
  }

  return aligned;
}

export async function extractVideoPosterFrame(
  videoPath: string,
  outputPath: string,
): Promise<boolean> {
  try {
    const { ffmpeg } = await resolveMediaBinaries();
    if (!ffmpeg || !existsSync(videoPath)) {
      return false;
    }
    await mkdir(path.dirname(outputPath), { recursive: true });
    const trySeek = async (seekSec: string): Promise<boolean> => {
      try {
        await execFileAsync(
          ffmpeg,
          [
            '-y',
            '-ss',
            seekSec,
            '-i',
            videoPath,
            '-frames:v',
            '1',
            '-q:v',
            '3',
            outputPath,
          ],
          { timeout: 10_000, maxBuffer: 2 * 1024 * 1024 },
        );
        const info = await stat(outputPath);
        return info.isFile() && info.size > 0;
      } catch {
        return false;
      }
    };

    if (await trySeek('0.1')) {
      return true;
    }
    return await trySeek('0');
  } catch {
    return false;
  }
}

export async function validateMp4Buffer(buffer: Buffer, ffmpeg: string, signal: AbortSignal): Promise<void> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'opentv-probe-'));
  try {
    const file = path.join(dir, 'output.mp4');
    await writeFile(file, buffer);
    await execFileAsync(ffmpeg, [
      '-v', 'error', '-xerror', '-abort_on', 'empty_output', '-f', 'mov', '-i', file, '-map', '0:v:0', '-f', 'null', '-',
    ], { signal, timeout: 60_000 });
  } catch (cause) {
    signal.throwIfAborted();
    throw new Error('Downloaded an invalid video. FFmpeg could not decode the MP4.', { cause });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function transcodeVideoBufferToMp4(
  inputBuffer: Buffer,
  inputExt = '.webm',
): Promise<Buffer | null> {
  let tmpDir: string | undefined;
  try {
    const { ffmpeg } = await resolveMediaBinaries();
    if (!ffmpeg) throw new Error('FFmpeg unavailable');
    tmpDir = await mkdtemp(path.join(os.tmpdir(), 'opentv-transcode-'));
    const safeExt = inputExt.startsWith('.') ? inputExt : `.${inputExt}`;
    const inPath = path.join(tmpDir, `input${safeExt}`);
    const outPath = path.join(tmpDir, 'output.mp4');
    await writeFile(inPath, inputBuffer);
    // Keep FFmpeg-only installs working. Dimensions are a bitrate hint for
    // OpenH264; the filter uses the actual frame after automatic rotation.
    const source = await probeMedia(inPath).catch(() => null);
    const width = Math.max(1280, source?.width || 0);
    const height = source?.width && source.height ? Math.ceil(width * source.height / source.width) : 720;
    const encoder = await videoEncoderArgs(ffmpeg, width, height, 24);
    await execFileAsync(
      ffmpeg,
      [
        '-y', '-abort_on', 'empty_output', '-i', inPath,
        '-vf',
        "scale='if(lt(iw,1280),1280,trunc(iw/2)*2)':'if(lt(iw,1280),trunc(ih*1280/iw/2)*2,trunc(ih/2)*2)':flags=lanczos,setsar=1,fps=24,format=yuv420p",
        ...encoder,
        '-movflags', '+faststart', '-an', outPath,
      ],
      { timeout: 45_000, maxBuffer: 4 * 1024 * 1024 },
    );
    const output = await readFile(outPath);
    if (!output.length) throw new Error('Empty MP4');
    return output;
  } catch (error) {
    // Avoid logging FFmpeg stderr, which can include paths and media metadata.
    const code = (error as NodeJS.ErrnoException)?.code ?? 'unknown';
    console.warn(`MP4 conversion failed (code ${code}). Keeping the original upload.`);
    return null;
  } finally {
    if (tmpDir) await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export const ffmpegMedia = {
  resolveMediaBinaries,
  getMediaToolStatus,
  probeMedia,
  extractVideoPosterFrame,
  transcodeVideoBufferToMp4,
  stitchClips,
  alignSequentialAudioTracks,
  buildSrtFromCues,
  buildSrtFromShots,
};
