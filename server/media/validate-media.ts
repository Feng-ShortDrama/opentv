import { spawn } from 'node:child_process';
import { mkdtemp, open, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  collectCanvasMediaRefs,
  formatMediaInputDiagnostics,
  mediaHealthKey,
  NodeValidationError,
  type ConsumedMediaRef,
  type MediaHealthMap,
  type MediaInputDiagnostic,
  type MediaInputInvalidReason,
  type MediaInputKind,
  type NodeValidationLocale,
} from '../../shared/node-validation.ts';
import type { CanvasDocument, ProjectMetadata } from '../../shared/types.ts';
import type { ProjectStore } from '../projects/store.ts';
import { resolveMediaBinaries } from './ffmpeg.ts';
import { probeImageBufferDimensions, probeImageFileDimensions } from './image-dimensions.ts';

const PROBE_TIMEOUT_MS = 10_000;
const DECODE_TIMEOUT_MS = 15_000;
const FALLBACK_HEADER_BYTES = 64 * 1024;
const VALIDATION_CONCURRENCY = 4;
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;

const IMAGE_ONLY_FORMAT_RE =
  /\b(?:image2|gif|ico|webp|bmp|png|jpeg|mjpeg|tiff|svg|psd|dds|pcx|ppm|pgm|pbm|pam|xpm|xbm|qoi|jxl)\b|_pipe\b/i;
const IMAGE_MAJOR_BRAND_RE = /^(?:avif|avis|heic|heix|hevc|hevx|mif1|msf1|heif)$/i;
const AUDIO_MAJOR_BRAND_RE = /^(?:M4A|M4B|M4P|mp4a|3ga)$/i;
const ISO_FOLLOWUP_BOX_TYPES = new Set(['moov', 'mdat', 'free', 'skip', 'wide', 'moof', 'pdin', 'meta', 'uuid']);
const OGG_VIDEO_BOS_PATTERNS: readonly (readonly number[])[] = [
  [0x80, 0x74, 0x68, 0x65, 0x6f, 0x72, 0x61], // \x80theora
  [0x42, 0x42, 0x43, 0x44], // BBCD
  [0x4f, 0x56, 0x50, 0x38, 0x30], // \x4fVP80
  [0x01, 0x76, 0x69, 0x64, 0x65, 0x6f, 0x00], // \x01video\x00
];
const OGG_AUDIO_BOS_PATTERNS: readonly (readonly number[])[] = [
  [0x01, 0x76, 0x6f, 0x72, 0x62, 0x69, 0x73], // \x01vorbis
  [0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64], // OpusHead
  [0x7f, 0x46, 0x4c, 0x41, 0x43], // \x7fFLAC
  [0x53, 0x70, 0x65, 0x65, 0x78, 0x20, 0x20, 0x20], // Speex   
];
const EBML_SEGMENT_BYTES = [0x18, 0x53, 0x80, 0x67];
const EBML_VIDEO_TRACK_BYTES = [0x83, 0x81, 0x01];
// Note: omit `ogg` here because `.ogv` (Ogg Theora/VP8 video) reports `format_name: "ogg"` and is validated via primary video streams.
const AUDIO_ONLY_FORMAT_RE =
  /\b(?:mp3|wav|flac|aac|aiff|amr|au|caf|mka|opus|wma|adts|ac3|eac3|dts|m4a)\b/i;
const VIDEO_CONTAINER_FORMAT_RE =
  /\b(?:mov|mp4|matroska|webm|avi|mpegts|mpeg|flv|asf|rm|ogv|vob|mxf|nut|y4m|rawvideo|h264|hevc)\b/i;
const MISSING_DECODER_RE = /Unknown decoder|Decoder\s+.+\s+not found|No decoder found/i;

export interface MediaFileValidationResult {
  ok: boolean;
  kind: MediaInputKind;
  reason?: MediaInputInvalidReason;
  sizeBytes?: number;
  detail?: string;
}

export interface MediaInputCheckItem {
  absPath: string;
  kind: MediaInputKind;
  label?: string;
  relativePath?: string;
  forcedReason?: MediaInputInvalidReason;
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  duration?: string;
  sample_rate?: string;
  disposition?: {
    attached_pic?: number;
  };
}

interface FfprobeOutput {
  format?: {
    format_name?: string;
    duration?: string;
    tags?: Record<string, string | undefined>;
  };
  streams?: FfprobeStream[];
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (!(error instanceof Error)) return false;
  return error.name === 'AbortError' || (error as NodeJS.ErrnoException).code === 'ABORT_ERR';
}

function isImageFormat(formatName: string, majorBrand: string): boolean {
  if (IMAGE_ONLY_FORMAT_RE.test(formatName)) return true;
  if (/\b(?:mov|mp4|m4a|3gp|3g2|mj2)\b/i.test(formatName) && IMAGE_MAJOR_BRAND_RE.test(majorBrand.trim())) {
    return true;
  }
  return false;
}

function isAudioOnlyFormat(formatName: string): boolean {
  return AUDIO_ONLY_FORMAT_RE.test(formatName) && !VIDEO_CONTAINER_FORMAT_RE.test(formatName);
}

function runMediaCommand(
  binary: string,
  args: string[],
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ stdout: string; stderr: string; exitCode: number | null }> {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timedOut = false;
    let aborted = false;
    let killEscalation: ReturnType<typeof setTimeout> | undefined;

    const terminateChild = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        // already exited
      }
      killEscalation = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // already exited
        }
      }, 250);
      killEscalation.unref?.();
    };

    const timer = setTimeout(() => {
      timedOut = true;
      terminateChild();
    }, timeoutMs);
    timer.unref?.();

    const onAbort = () => {
      aborted = true;
      terminateChild();
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const cleanup = () => {
      clearTimeout(timer);
      if (killEscalation) clearTimeout(killEscalation);
      signal?.removeEventListener('abort', onAbort);
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdoutBytes >= MAX_OUTPUT_BYTES) return;
      const slice = chunk.subarray(0, MAX_OUTPUT_BYTES - stdoutBytes);
      stdoutChunks.push(slice);
      stdoutBytes += slice.length;
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderrBytes >= MAX_OUTPUT_BYTES) return;
      const slice = chunk.subarray(0, MAX_OUTPUT_BYTES - stderrBytes);
      stderrChunks.push(slice);
      stderrBytes += slice.length;
    });

    child.once('error', (err) => {
      cleanup();
      reject(err);
    });

    child.once('close', (code) => {
      cleanup();
      if (aborted || signal?.aborted) {
        const abortErr = signal?.reason instanceof Error
          ? signal.reason
          : Object.assign(new Error('Media validation aborted'), { name: 'AbortError' });
        reject(abortErr);
        return;
      }
      if (timedOut) {
        reject(new Error(`Media validation command timed out after ${timeoutMs}ms`));
        return;
      }
      resolve({
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        exitCode: code,
      });
    });
  });
}

async function runFfprobe(
  ffprobe: string,
  filePath: string,
  signal?: AbortSignal,
): Promise<FfprobeOutput | null> {
  signal?.throwIfAborted();
  try {
    const res = await runMediaCommand(
      ffprobe,
      ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      PROBE_TIMEOUT_MS,
      signal,
    );
    if (res.exitCode !== 0) return null;
    const parsed = JSON.parse(res.stdout) as FfprobeOutput;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (error) {
    if (isAbortError(error, signal)) throw error;
    return null;
  }
}

async function decodeWithFfmpeg(
  ffmpeg: string,
  filePath: string,
  kind: MediaInputKind,
  signal?: AbortSignal,
): Promise<{ ok: boolean; missingDecoder?: boolean }> {
  signal?.throwIfAborted();
  const args =
    kind === 'audio'
      ? ['-v', 'error', '-abort_on', 'empty_output', '-i', filePath, '-map', '0:a:0', '-t', '0.5', '-f', 'null', '-']
      : ['-v', 'error', '-abort_on', 'empty_output', '-i', filePath, '-map', '0:V:0', '-frames:v', '1', '-f', 'null', '-'];
  try {
    const res = await runMediaCommand(ffmpeg, args, DECODE_TIMEOUT_MS, signal);
    if (res.exitCode === 0) return { ok: true };
    return { ok: false, missingDecoder: MISSING_DECODER_RE.test(res.stderr) };
  } catch (error) {
    if (isAbortError(error, signal)) throw error;
    return { ok: false };
  }
}

async function readHeaderSlice(filePath: string, size: number): Promise<Buffer> {
  const len = Math.min(size, FALLBACK_HEADER_BYTES);
  const handle = await open(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(len);
    let offset = 0;
    while (offset < len) {
      const { bytesRead } = await handle.read(buf, offset, len - offset, offset);
      if (bytesRead <= 0) break;
      offset += bytesRead;
    }
    return buf.subarray(0, offset);
  } finally {
    await handle.close().catch(() => undefined);
  }
}

function bufferIncludesBytes(buf: Buffer, needle: string | readonly number[]): boolean {
  const bytes = typeof needle === 'string' ? Buffer.from(needle, 'latin1') : Buffer.from(needle);
  return buf.indexOf(bytes) !== -1;
}

function matchesPatternAt(buf: Buffer, offset: number, pattern: readonly number[]): boolean {
  if (offset + pattern.length > buf.length) return false;
  for (let i = 0; i < pattern.length; i += 1) {
    if (buf[offset + i] !== pattern[i]) return false;
  }
  return true;
}

function readIsoBox(
  buf: Buffer,
  offset: number,
  totalSize: number,
): { type: string; size: number } | undefined {
  if (offset + 8 > buf.length || offset + 8 > totalSize) return undefined;
  const rawSize = buf.readUInt32BE(offset);
  const type = buf.subarray(offset + 4, offset + 8).toString('latin1');
  if (!/^[\x20-\x7e]{4}$/.test(type)) return undefined;
  let size = rawSize;
  if (size === 0) {
    size = totalSize - offset;
  } else if (size === 1) {
    if (offset + 16 > buf.length) return undefined;
    size = buf.readUInt32BE(offset + 8) * 2 ** 32 + buf.readUInt32BE(offset + 12);
  }
  if (!Number.isSafeInteger(size) || size < 8 || offset + size > totalSize) return undefined;
  return { type, size };
}

function detectIsoBmffContainer(
  buf: Buffer,
  totalSize: number,
): 'image' | 'audio' | 'video' | 'corrupt' | undefined {
  if (buf.length < 12 || buf.subarray(4, 8).toString('latin1') !== 'ftyp') return undefined;
  const brand = buf.subarray(8, 12).toString('latin1').trim();
  const brandKind: 'image' | 'audio' | 'video' =
    IMAGE_MAJOR_BRAND_RE.test(brand)
      ? 'image'
      : AUDIO_MAJOR_BRAND_RE.test(brand)
        ? 'audio'
        : 'video';
  if (totalSize < 32) return 'corrupt';
  const ftypSize = buf.readUInt32BE(0);
  if (ftypSize < 16 || ftypSize >= totalSize) return 'corrupt';
  const next = readIsoBox(buf, ftypSize, totalSize);
  if (!next || !ISO_FOLLOWUP_BOX_TYPES.has(next.type)) return 'corrupt';
  return brandKind;
}

function hasValidEbmlHeader(buf: Buffer, totalSize: number): boolean {
  if (totalSize < 32 || buf.length < 4) return false;
  if (!(buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3)) return false;
  return bufferIncludesBytes(buf, 'webm')
    || bufferIncludesBytes(buf, 'matroska')
    || bufferIncludesBytes(buf, EBML_SEGMENT_BYTES);
}

function detectOggContainer(
  buf: Buffer,
  totalSize: number,
): 'video' | 'audio' | 'corrupt' | undefined {
  if (buf.length < 4 || buf.subarray(0, 4).toString('latin1') !== 'OggS') return undefined;
  if (buf.length < 28 || buf[4] !== 0) return 'corrupt';
  const pageSegments = buf[26]!;
  const payloadOffset = 27 + pageSegments;
  if (totalSize <= payloadOffset + 7 || payloadOffset >= buf.length) return 'corrupt';
  if (OGG_VIDEO_BOS_PATTERNS.some((pattern) => matchesPatternAt(buf, payloadOffset, pattern))) return 'video';
  if (OGG_AUDIO_BOS_PATTERNS.some((pattern) => matchesPatternAt(buf, payloadOffset, pattern))) return 'audio';
  return 'corrupt';
}

function hasValidTiffHeader(buf: Buffer, totalSize: number): boolean {
  if (totalSize < 26 || buf.length < 8) return false;
  const order = buf.subarray(0, 2).toString('latin1');
  if (order !== 'II' && order !== 'MM') return false;
  const littleEndian = order === 'II';
  if ((littleEndian ? buf.readUInt16LE(2) : buf.readUInt16BE(2)) !== 42) return false;
  const ifdOffset = littleEndian ? buf.readUInt32LE(4) : buf.readUInt32BE(4);
  if (ifdOffset < 8 || ifdOffset + 2 > totalSize) return false;
  if (ifdOffset + 2 <= buf.length) {
    const entryCount = littleEndian ? buf.readUInt16LE(ifdOffset) : buf.readUInt16BE(ifdOffset);
    if (entryCount <= 0 || ifdOffset + 2 + entryCount * 12 > totalSize) return false;
  }
  return true;
}

function hasValidImageMagic(buf: Buffer, totalSize: number): boolean {
  if (probeImageBufferDimensions(buf)) return true;
  if (hasValidTiffHeader(buf, totalSize)) return true;
  return detectIsoBmffContainer(buf, totalSize) === 'image';
}

function hasValidAviHeader(buf: Buffer, totalSize: number): boolean {
  if (totalSize < 64 || buf.length < 16) return false;
  if (buf.subarray(0, 4).toString('latin1') !== 'RIFF' || buf.subarray(8, 12).toString('latin1') !== 'AVI ') return false;
  if (buf.readUInt32LE(4) < 24) return false;
  return bufferIncludesBytes(buf.subarray(12), 'LIST');
}

function hasValidFlvHeader(buf: Buffer, totalSize: number): boolean {
  if (buf.length < 9 || buf.subarray(0, 3).toString('latin1') !== 'FLV') return false;
  if (buf[3] !== 1 || (buf[4]! & 0x01) === 0) return false;
  const dataOffset = buf.readUInt32BE(5);
  if (dataOffset < 9) return false;
  return totalSize > dataOffset + 15;
}

function hasValidMpegTsHeader(buf: Buffer, totalSize: number): boolean {
  if (totalSize < 376 || buf.length < 189) return false;
  if (buf[0] !== 0x47 || buf[188] !== 0x47) return false;
  if (buf.length >= 377) return buf[376] === 0x47;
  return true;
}

function hasValidWavHeader(buf: Buffer, totalSize: number): boolean {
  if (totalSize < 44 || buf.length < 12) return false;
  if (buf.subarray(0, 4).toString('latin1') !== 'RIFF' || buf.subarray(8, 12).toString('latin1') !== 'WAVE') return false;
  if (buf.readUInt32LE(4) < 36) return false;
  let offset = 12;
  let foundFmt = false;
  let foundData = false;
  while (offset + 8 <= buf.length) {
    const id = buf.subarray(offset, offset + 4).toString('latin1');
    const size = buf.readUInt32LE(offset + 4);
    if (id === 'fmt ') {
      if (size >= 16) foundFmt = true;
    } else if (id === 'data') {
      if (size > 0) foundData = true;
    }
    const advance = 8 + size + (size % 2);
    if (!Number.isFinite(advance) || advance < 8) break;
    offset += advance;
  }
  return foundFmt && foundData;
}

function hasValidAiffHeader(buf: Buffer, totalSize: number): boolean {
  if (totalSize < 46 || buf.length < 12) return false;
  if (buf.subarray(0, 4).toString('latin1') !== 'FORM') return false;
  const formType = buf.subarray(8, 12).toString('latin1');
  if (formType !== 'AIFF' && formType !== 'AIFC') return false;
  if (buf.readUInt32BE(4) < 38) return false;
  return bufferIncludesBytes(buf.subarray(12), 'COMM');
}

function hasValidFlacHeader(buf: Buffer, totalSize: number): boolean {
  if (totalSize < 42 || buf.length < 21) return false;
  if (buf.subarray(0, 4).toString('latin1') !== 'fLaC') return false;
  if ((buf[4]! & 0x7f) !== 0) return false;
  const blockLength = (buf[5]! << 16) | (buf[6]! << 8) | buf[7]!;
  if (blockLength !== 34) return false;
  const sampleRate = (buf[18]! << 12) | (buf[19]! << 4) | (buf[20]! >> 4);
  return sampleRate > 0;
}

function isValidMpegFrameHeader(buf: Buffer, offset: number): boolean {
  if (offset + 4 > buf.length) return false;
  const b0 = buf[offset]!;
  const b1 = buf[offset + 1]!;
  const b2 = buf[offset + 2]!;
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return false;
  const version = (b1 >> 3) & 0x03;
  const layer = (b1 >> 1) & 0x03;
  if (version === 0x01 || layer === 0x00) return false;
  const bitrateIdx = (b2 >> 4) & 0x0f;
  const sampleRateIdx = (b2 >> 2) & 0x03;
  return bitrateIdx !== 0x0f && sampleRateIdx !== 0x03;
}

function isValidAdtsFrameHeader(buf: Buffer, offset: number, totalSize: number): boolean {
  if (offset + 7 > buf.length) return false;
  const b0 = buf[offset]!;
  const b1 = buf[offset + 1]!;
  if (b0 !== 0xff || (b1 & 0xf0) !== 0xf0) return false;
  const layer = (b1 >> 1) & 0x03;
  if (layer !== 0x00) return false;
  const sampleRateIdx = (buf[offset + 2]! >> 2) & 0x0f;
  if (sampleRateIdx >= 13) return false;
  const frameLen =
    ((buf[offset + 3]! & 0x03) << 11) |
    (buf[offset + 4]! << 3) |
    ((buf[offset + 5]! & 0xe0) >> 5);
  return frameLen >= 7 && frameLen <= totalSize;
}

function isValidAudioFrameHeader(buf: Buffer, offset: number, totalSize: number): boolean {
  if (offset + 4 > buf.length) return false;
  if (buf[offset] !== 0xff || (buf[offset + 1]! & 0xe0) !== 0xe0) return false;
  const layer = (buf[offset + 1]! >> 1) & 0x03;
  if (layer === 0x00) return isValidAdtsFrameHeader(buf, offset, totalSize);
  return isValidMpegFrameHeader(buf, offset);
}

function hasValidId3Mp3Header(buf: Buffer, totalSize: number): boolean {
  if (buf.length < 10 || totalSize < 10) return false;
  if (buf.subarray(0, 3).toString('latin1') !== 'ID3') return false;
  if (buf[3]! > 4 || buf[4] !== 0) return false;
  for (let i = 6; i <= 9; i += 1) {
    if ((buf[i]! & 0x80) !== 0) return false;
  }
  const tagSize =
    ((buf[6]! & 0x7f) << 21) |
    ((buf[7]! & 0x7f) << 14) |
    ((buf[8]! & 0x7f) << 7) |
    (buf[9]! & 0x7f);
  if (totalSize < 10 + tagSize + 24) return false;
  const frameStart = 10 + tagSize;
  if (frameStart + 4 <= buf.length) {
    const scanLimit = Math.min(buf.length - 4, frameStart + 8);
    let foundFrame = false;
    for (let offset = frameStart; offset <= scanLimit; offset += 1) {
      if (isValidAudioFrameHeader(buf, offset, totalSize)) {
        foundFrame = true;
        break;
      }
    }
    if (!foundFrame) return false;
  }
  return true;
}

function hasValidAudioMagic(buf: Buffer, totalSize: number): boolean {
  if (totalSize < 16 || buf.length < 12) return false;
  if (hasValidWavHeader(buf, totalSize)) return true;
  if (hasValidAiffHeader(buf, totalSize)) return true;
  if (hasValidFlacHeader(buf, totalSize)) return true;
  if (detectOggContainer(buf, totalSize) === 'audio') return true;
  if (detectIsoBmffContainer(buf, totalSize) === 'audio') return true;
  if (hasValidEbmlHeader(buf, totalSize) && !bufferIncludesBytes(buf, EBML_VIDEO_TRACK_BYTES)) return true;
  if (hasValidId3Mp3Header(buf, totalSize)) return true;
  if (buf[0] === 0xff && (buf[1]! & 0xe0) === 0xe0 && totalSize >= 32 && isValidAudioFrameHeader(buf, 0, totalSize)) return true;
  return false;
}

function validateFallbackBuffer(
  buf: Buffer,
  totalSize: number,
  kind: MediaInputKind,
): MediaFileValidationResult {
  if (totalSize === 0 || buf.length === 0) {
    return { ok: false, kind, reason: 'empty', sizeBytes: 0, detail: 'File is empty (0 bytes)' };
  }
  if (kind === 'image') {
    if (hasValidImageMagic(buf, totalSize)) return { ok: true, kind, sizeBytes: totalSize };
    return { ok: false, kind, reason: 'corrupt', sizeBytes: totalSize, detail: 'Unrecognized or truncated image header' };
  }
  if (kind === 'video') {
    if (hasValidImageMagic(buf, totalSize)) {
      return { ok: false, kind, reason: 'wrong_kind', sizeBytes: totalSize, detail: 'File is a static image, not a video' };
    }
    const iso = detectIsoBmffContainer(buf, totalSize);
    if (iso === 'audio') {
      return { ok: false, kind, reason: 'wrong_kind', sizeBytes: totalSize, detail: 'File is audio-only, not a video' };
    }
    const ogg = detectOggContainer(buf, totalSize);
    if (ogg === 'audio') {
      return { ok: false, kind, reason: 'wrong_kind', sizeBytes: totalSize, detail: 'File is audio-only Ogg, not a video' };
    }
    const hasVideoContainer =
      iso === 'video' ||
      ogg === 'video' ||
      hasValidEbmlHeader(buf, totalSize) ||
      hasValidAviHeader(buf, totalSize) ||
      hasValidFlvHeader(buf, totalSize) ||
      hasValidMpegTsHeader(buf, totalSize);
    if (hasVideoContainer) return { ok: true, kind, sizeBytes: totalSize };
    return { ok: false, kind, reason: 'corrupt', sizeBytes: totalSize, detail: 'Unrecognized or truncated video container' };
  }
  if (hasValidImageMagic(buf, totalSize)) {
    return { ok: false, kind, reason: 'wrong_kind', sizeBytes: totalSize, detail: 'File is an image, not audio' };
  }
  const iso = detectIsoBmffContainer(buf, totalSize);
  if (iso === 'video') {
    return { ok: false, kind, reason: 'wrong_kind', sizeBytes: totalSize, detail: 'File is a video container, not audio' };
  }
  const ogg = detectOggContainer(buf, totalSize);
  if (ogg === 'video') {
    return { ok: false, kind, reason: 'wrong_kind', sizeBytes: totalSize, detail: 'File is a video Ogg container, not audio' };
  }
  if (
    (hasValidEbmlHeader(buf, totalSize) && bufferIncludesBytes(buf, EBML_VIDEO_TRACK_BYTES)) ||
    hasValidAviHeader(buf, totalSize) ||
    hasValidFlvHeader(buf, totalSize) ||
    hasValidMpegTsHeader(buf, totalSize)
  ) {
    return { ok: false, kind, reason: 'wrong_kind', sizeBytes: totalSize, detail: 'File is a video container, not audio' };
  }
  if (hasValidAudioMagic(buf, totalSize)) return { ok: true, kind, sizeBytes: totalSize };
  return { ok: false, kind, reason: 'corrupt', sizeBytes: totalSize, detail: 'Unrecognized or truncated audio file' };
}

export async function validateMediaFile(
  absPath: string,
  kind: MediaInputKind,
  options: {
    signal?: AbortSignal;
    binaries?: { ffmpeg?: string | null; ffprobe?: string | null };
  } = {},
): Promise<MediaFileValidationResult> {
  const { signal } = options;
  signal?.throwIfAborted();

  let info;
  try {
    info = await stat(absPath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { ok: false, kind, reason: 'missing', sizeBytes: 0, detail: 'File not found' };
    }
    return { ok: false, kind, reason: 'unreadable', detail: 'Cannot access file' };
  }

  if (!info.isFile()) {
    return { ok: false, kind, reason: 'unreadable', detail: 'Not a regular file' };
  }
  if (info.size === 0) {
    return { ok: false, kind, reason: 'empty', sizeBytes: 0, detail: 'File is empty (0 bytes)' };
  }

  const { ffmpeg, ffprobe } = options.binaries ?? await resolveMediaBinaries();

  if (ffprobe) {
    const probed = await runFfprobe(ffprobe, absPath, signal);
    if (!probed) {
      return { ok: false, kind, reason: 'corrupt', sizeBytes: info.size, detail: 'Failed to probe media container' };
    }

    const formatName = probed.format?.format_name ?? '';
    const majorBrand = probed.format?.tags?.major_brand ?? probed.format?.tags?.MAJOR_BRAND ?? '';
    const streams = probed.streams ?? [];
    const primaryVideoStreams = streams.filter(
      (s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1,
    );
    const audioStreams = streams.filter((s) => s.codec_type === 'audio' && s.codec_name && s.codec_name !== 'none');
    const imageFmt = isImageFormat(formatName, majorBrand);

    if (kind === 'image') {
      const validImageStream = primaryVideoStreams.find((s) => (s.width ?? 0) > 0 && (s.height ?? 0) > 0);
      if (!validImageStream) {
        return { ok: false, kind, reason: 'corrupt', sizeBytes: info.size, detail: 'Image has no decodable dimensions' };
      }
      if (!imageFmt) {
        return { ok: false, kind, reason: 'wrong_kind', sizeBytes: info.size, detail: `Unexpected image container: ${formatName}` };
      }
      if (ffmpeg) {
        const decoded = await decodeWithFfmpeg(ffmpeg, absPath, 'image', signal);
        if (!decoded.ok) {
          if (decoded.missingDecoder && (await probeImageFileDimensions(absPath))) {
            return { ok: true, kind, sizeBytes: info.size };
          }
          return { ok: false, kind, reason: 'corrupt', sizeBytes: info.size, detail: 'FFmpeg failed to decode image' };
        }
      }
      return { ok: true, kind, sizeBytes: info.size };
    }

    if (kind === 'video') {
      if (imageFmt || isAudioOnlyFormat(formatName)) {
        return { ok: false, kind, reason: 'wrong_kind', sizeBytes: info.size, detail: `Not a video container: ${formatName}` };
      }
      const validVideoStream = primaryVideoStreams.find((s) => (s.width ?? 0) > 0 && (s.height ?? 0) > 0);
      if (!validVideoStream) {
        return { ok: false, kind, reason: 'wrong_kind', sizeBytes: info.size, detail: 'No decodable video stream found' };
      }
      if (ffmpeg) {
        const decoded = await decodeWithFfmpeg(ffmpeg, absPath, 'video', signal);
        if (!decoded.ok) {
          return { ok: false, kind, reason: 'corrupt', sizeBytes: info.size, detail: 'FFmpeg failed to decode video frame' };
        }
      }
      return { ok: true, kind, sizeBytes: info.size };
    }

    // kind === 'audio'
    if (imageFmt || primaryVideoStreams.length > 0) {
      return { ok: false, kind, reason: 'wrong_kind', sizeBytes: info.size, detail: `Not an audio container: ${formatName}` };
    }
    if (audioStreams.length === 0) {
      return { ok: false, kind, reason: 'wrong_kind', sizeBytes: info.size, detail: 'No decodable audio stream found' };
    }
    if (ffmpeg) {
      const decoded = await decodeWithFfmpeg(ffmpeg, absPath, 'audio', signal);
      if (!decoded.ok) {
        return { ok: false, kind, reason: 'corrupt', sizeBytes: info.size, detail: 'FFmpeg failed to decode audio samples' };
      }
    }
    return { ok: true, kind, sizeBytes: info.size };
  }

  // Fallback when ffprobe is unavailable
  const slice = await readHeaderSlice(absPath, info.size);
  const headerCheck = validateFallbackBuffer(slice, info.size, kind);
  if (!headerCheck.ok) {
    // Camera/Photoshop JPEGs can place >64 KiB of EXIF/ICC APP segments before SOF; scan full file before rejecting.
    if (kind === 'image' && (await probeImageFileDimensions(absPath))) {
      // Valid raster dimensions confirmed; proceed to optional FFmpeg decode below.
    } else {
      return headerCheck;
    }
  }

  if (ffmpeg) {
    const decoded = await decodeWithFfmpeg(ffmpeg, absPath, kind, signal);
    if (!decoded.ok && !decoded.missingDecoder) {
      return { ok: false, kind, reason: 'corrupt', sizeBytes: info.size, detail: `FFmpeg failed to decode ${kind}` };
    }
  }
  return { ok: true, kind, sizeBytes: info.size };
}

async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  let nextIdx = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx;
      nextIdx += 1;
      await worker(items[idx]!);
    }
  });
  await Promise.all(runners);
}

export async function validateMediaInputs(
  items: readonly MediaInputCheckItem[],
  options: { signal?: AbortSignal; ignoreMissing?: boolean } = {},
): Promise<MediaInputDiagnostic[]> {
  const deduped: MediaInputCheckItem[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!item.absPath) continue;
    const key = `${item.kind}:${item.absPath}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }
  if (deduped.length === 0) return [];

  const results = Array.from<MediaInputDiagnostic | undefined>({ length: deduped.length });
  await runWithConcurrency(
    deduped.map((item, index) => ({ item, index })),
    VALIDATION_CONCURRENCY,
    async ({ item, index }) => {
      const fallbackName = path.basename(item.relativePath || item.absPath);
      if (item.forcedReason) {
        if (options.ignoreMissing && item.forcedReason === 'missing') return;
        results[index] = {
          relativePath: item.relativePath || fallbackName,
          kind: item.kind,
          name: item.label?.trim() || fallbackName,
          reason: item.forcedReason,
        };
        return;
      }
      const check = await validateMediaFile(item.absPath, item.kind, { signal: options.signal });
      if (check.ok) return;
      if (options.ignoreMissing && check.reason === 'missing') return;
      results[index] = {
        relativePath: item.relativePath || fallbackName,
        kind: item.kind,
        name: item.label?.trim() || fallbackName,
        reason: check.reason ?? 'corrupt',
        ...(check.sizeBytes !== undefined ? { sizeBytes: check.sizeBytes } : {}),
        ...(check.detail ? { detail: check.detail } : {}),
      };
    },
  );
  return results.filter((diag): diag is MediaInputDiagnostic => Boolean(diag));
}

export async function assertValidMediaInputs(
  items: readonly MediaInputCheckItem[],
  options: { signal?: AbortSignal; locale?: NodeValidationLocale; ignoreMissing?: boolean } = {},
): Promise<void> {
  const diagnostics = await validateMediaInputs(items, options);
  if (diagnostics.length === 0) return;
  const { code, message } = formatMediaInputDiagnostics(diagnostics, options.locale ?? 'zh-CN');
  throw new NodeValidationError(message, code);
}

async function validateMediaBuffer(
  buffer: Buffer,
  kind: MediaInputKind,
  label: string,
  options: { signal?: AbortSignal; locale?: NodeValidationLocale } = {},
): Promise<void> {
  if (buffer.length === 0) {
    const { code, message } = formatMediaInputDiagnostics(
      [{ relativePath: label, name: label, kind, reason: 'empty', sizeBytes: 0 }],
      options.locale ?? 'zh-CN',
    );
    throw new NodeValidationError(message, code);
  }

  const { ffmpeg, ffprobe } = await resolveMediaBinaries();
  if (!ffmpeg && !ffprobe) {
    const check = validateFallbackBuffer(buffer, buffer.length, kind);
    if (!check.ok) {
      const { code, message } = formatMediaInputDiagnostics(
        [{ relativePath: label, name: label, kind, reason: check.reason ?? 'corrupt', sizeBytes: buffer.length }],
        options.locale ?? 'zh-CN',
      );
      throw new NodeValidationError(message, code);
    }
    return;
  }

  const dir = await mkdtemp(path.join(os.tmpdir(), 'opentv-media-check-'));
  try {
    const ext = kind === 'image' ? '.bin' : kind === 'video' ? '.mp4' : '.audio';
    const tmpFile = path.join(dir, `input${ext}`);
    await writeFile(tmpFile, buffer);
    const check = await validateMediaFile(tmpFile, kind, { signal: options.signal });
    if (!check.ok) {
      const { code, message } = formatMediaInputDiagnostics(
        [{ relativePath: label, name: label, kind, reason: check.reason ?? 'corrupt', sizeBytes: buffer.length }],
        options.locale ?? 'zh-CN',
      );
      throw new NodeValidationError(message, code);
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function validateProviderMediaInput(
  input: string | Buffer,
  kind: MediaInputKind,
  options: { signal?: AbortSignal; locale?: NodeValidationLocale; label?: string } = {},
): Promise<void> {
  if (Buffer.isBuffer(input)) {
    const fallbackLabel = options.label?.trim() || (kind === 'image' ? 'image' : kind === 'video' ? 'video' : 'audio');
    await validateMediaBuffer(input, kind, fallbackLabel, options);
    return;
  }

  const trimmed = input.trim();
  if (!trimmed) {
    const fallbackLabel = options.label?.trim() || kind;
    const { code, message } = formatMediaInputDiagnostics(
      [{ relativePath: fallbackLabel, name: fallbackLabel, kind, reason: 'empty', sizeBytes: 0 }],
      options.locale ?? 'zh-CN',
    );
    throw new NodeValidationError(message, code);
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return;
  }
  const dataMatch = /^data:([^;,]+)?(;base64)?,(.*)$/is.exec(trimmed);
  if (dataMatch) {
    const payload = dataMatch[3] ?? '';
    const isBase64 = Boolean(dataMatch[2]);
    let decoded: Buffer;
    try {
      decoded = isBase64 ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8');
    } catch {
      const fallbackLabel = options.label?.trim() || kind;
      const { code, message } = formatMediaInputDiagnostics(
        [{ relativePath: fallbackLabel, name: fallbackLabel, kind, reason: 'corrupt' }],
        options.locale ?? 'zh-CN',
      );
      throw new NodeValidationError(message, code);
    }
    const fallbackLabel = options.label?.trim() || kind;
    await validateMediaBuffer(decoded, kind, fallbackLabel, options);
    return;
  }

  const baseName = options.label?.trim() || path.basename(trimmed);
  await assertValidMediaInputs(
    [{ absPath: trimmed, kind, label: baseName, relativePath: baseName }],
    { signal: options.signal, locale: options.locale },
  );
}

export async function inspectCanvasMediaHealth(
  store: ProjectStore,
  project: ProjectMetadata,
  canvas: CanvasDocument,
  options: {
    signal?: AbortSignal;
    assets?: readonly ConsumedMediaRef[];
  } = {},
): Promise<MediaHealthMap> {
  const refs = options.assets !== undefined
    ? options.assets
    : collectCanvasMediaRefs(canvas, project.entities);
  if (refs.length === 0) return {};

  const deduped: ConsumedMediaRef[] = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    if (!ref.relativePath?.trim()) continue;
    const key = mediaHealthKey(ref.kind, ref.relativePath);
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(ref);
  }

  const health: Record<string, MediaInputDiagnostic> = {};
  await runWithConcurrency(deduped, VALIDATION_CONCURRENCY, async (ref) => {
    const key = mediaHealthKey(ref.kind, ref.relativePath);
    let absPath: string;
    try {
      absPath = await store.resolveAssetAbsolutePath(project.id, ref.relativePath);
    } catch {
      health[key] = {
        relativePath: ref.relativePath,
        kind: ref.kind,
        name: ref.label || path.basename(ref.relativePath),
        reason: 'unreadable',
      };
      return;
    }

    const check = await validateMediaFile(absPath, ref.kind, { signal: options.signal });
    if (!check.ok) {
      health[key] = {
        relativePath: ref.relativePath,
        kind: ref.kind,
        name: ref.label || path.basename(ref.relativePath),
        reason: check.reason ?? 'corrupt',
        ...(check.sizeBytes !== undefined ? { sizeBytes: check.sizeBytes } : {}),
        ...(check.detail ? { detail: check.detail } : {}),
      };
    }
  });

  return health;
}
