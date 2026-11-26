/**
 * FFmpeg / FFprobe: finding them, what this build can encode, and reading a media file's facts. FFmpeg is always run as
 * a separate program with an argument list (never a shell string), on files this server named itself.
 */
import { spawn } from 'node:child_process';
import { env } from '../config/env.js';

export const ffmpegBin = () => env.FFMPEG_PATH || 'ffmpeg';
export const ffprobeBin = () => env.FFPROBE_PATH || 'ffprobe';

export function run(bin: string, args: string[], ms = 60_000): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out.length < 2_000_000 ? (out += d) : null));
    child.stderr.on('data', (d) => (err.length < 200_000 ? (err += d) : null));
    const timer = setTimeout(() => child.kill('SIGKILL'), ms);
    child.on('error', (e) => (clearTimeout(timer), reject(e)));
    child.on('close', (code) => (clearTimeout(timer), resolve({ code, out, err })));
  });
}

export type Encoders = { ok: boolean; video: string | null; audio: string | null; version: string | null; error?: string };
let cached: { at: number; value: Encoders } | null = null;

/** What the installed FFmpeg can do (checked once a minute at most). H.264: libx264, then openh264, then OS encoders. */
export async function encoders(): Promise<Encoders> {
  if (cached && Date.now() - cached.at < 60_000) return cached.value;
  let value: Encoders;
  try {
    const [v, e] = await Promise.all([run(ffmpegBin(), ['-hide_banner', '-version'], 15_000), run(ffmpegBin(), ['-hide_banner', '-encoders'], 15_000)]);
    const list = e.out;
    const has = (name: string) => new RegExp(`^\\s*[VAS][.A-Z]{5}\\s+${name}\\s`, 'm').test(list);
    const video = ['libx264', 'libopenh264', 'h264_mf', 'h264_videotoolbox', 'h264_vaapi'].find(has) ?? null;
    const audio = ['aac', 'libfdk_aac'].find(has) ?? null;
    value = { ok: !!video && !!audio, video, audio, version: v.out.split('\n')[0]?.trim() ?? null, ...(!video || !audio ? { error: `This FFmpeg build has no ${!video ? 'H.264' : 'AAC'} encoder` } : {}) };
  } catch (err) {
    value = { ok: false, video: null, audio: null, version: null, error: `FFmpeg was not found (${(err as Error).message}). Install it, or set FFMPEG_PATH.` };
  }
  cached = { at: Date.now(), value };
  return value;
}

export type Probe = { durationMs: number; video: { codec: string; width: number; height: number } | null; audio: { codec: string } | null; format: string };

export async function probe(path: string): Promise<Probe | null> {
  try {
    const r = await run(ffprobeBin(), ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path], 30_000);
    if (r.code !== 0) return null;
    const j = JSON.parse(r.out) as { format?: { duration?: string; format_name?: string }; streams?: Array<{ codec_type?: string; codec_name?: string; width?: number; height?: number; duration?: string }> };
    const v = j.streams?.find((s) => s.codec_type === 'video');
    const a = j.streams?.find((s) => s.codec_type === 'audio');
    const dur = Number(j.format?.duration ?? a?.duration ?? v?.duration ?? 0);
    return {
      durationMs: Number.isFinite(dur) ? Math.round(dur * 1000) : 0,
      video: v ? { codec: v.codec_name ?? '', width: v.width ?? 0, height: v.height ?? 0 } : null,
      audio: a ? { codec: a.codec_name ?? '' } : null,
      format: j.format?.format_name ?? '',
    };
  } catch {
    return null;
  }
}

/** Accepted asset files: by extension and the first bytes (not just the name). */
export const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp'] as const;
export const AUDIO_EXT = ['mp3', 'wav', 'm4a', 'ogg', 'oga', 'webm', 'aac', 'opus'] as const;

export function sniff(buf: Buffer): 'png' | 'jpg' | 'webp' | 'audio' | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  // Audio containers: ID3 / MPEG frame, RIFF WAVE, MP4 ftyp, Ogg, EBML (WebM), ADTS AAC.
  if (buf.toString('ascii', 0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1]! & 0xe0) === 0xe0)) return 'audio';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE') return 'audio';
  if (buf.toString('ascii', 4, 8) === 'ftyp') return 'audio';
  if (buf.toString('ascii', 0, 4) === 'OggS') return 'audio';
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'audio';
  return null;
}
