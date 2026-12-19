import { spawn as nodeSpawn } from "node:child_process";
import { isAbsolute, resolve, sep } from "node:path";

// Pro video step (build plan 2026-12-19, section 3): clips + captions + music -> one MP4, made by FFmpeg
// on the worker. Arguments are built here as an array and FFmpeg runs without a shell, inside one job
// folder, reading only files in that folder (-protocol_whitelist file,pipe: never a URL), with a time limit.
// Clips that show beneficiaries need a ConsentRecord check before they reach this step (CLAUDE.md section 5);
// that check belongs to the job route, which is not built yet.

export const FORMATS = { reel: { width: 1080, height: 1920 }, square: { width: 1080, height: 1080 } } as const;
export type VideoFormat = keyof typeof FORMATS;

export interface VideoPlan {
  clips: string[];            // file names inside the job folder, in order
  captions?: string;          // an .srt file name inside the job folder (captions.ts)
  music?: string;             // an audio file name inside the job folder; looped and faded to the video's length
  keepClipAudio?: boolean;    // every clip must then have an audio track
  format: VideoFormat;
  output: string;             // .mp4 file name inside the job folder
  maxSeconds?: number;        // hard cap on the output length (default 90)
  musicVolumeDb?: number;     // default -18 dB under clip audio, -6 dB when music is the only sound
}

export class VideoPlanError extends Error {
  constructor(message: string) { super(message); this.name = "VideoPlanError"; }
}

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const VIDEO_EXT = /\.(mp4|mov|m4v|webm)$/i, AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg)$/i;

function fileIn(workDir: string, name: string, ext: RegExp, what: string): string {
  if (!SAFE_NAME.test(name) || name.includes("..") || !ext.test(name)) throw new VideoPlanError(`${what} must be a plain file name in the job folder, like clip-1.mp4.`);
  const full = resolve(workDir, name);
  if (!full.startsWith(resolve(workDir) + sep)) throw new VideoPlanError(`${what} is outside the job folder.`);
  return name; // relative: FFmpeg runs with the job folder as its working directory
}

/** The FFmpeg argument list for a plan. Pure: checks names and numbers, touches no files. */
export function buildFfmpegArgs(plan: VideoPlan, workDir: string): string[] {
  if (!isAbsolute(workDir)) throw new VideoPlanError("The job folder must be an absolute path.");
  if (!plan.clips.length || plan.clips.length > 20) throw new VideoPlanError("Use between 1 and 20 clips.");
  const { width: W, height: H } = FORMATS[plan.format] ?? (() => { throw new VideoPlanError("Unknown video format."); })();
  const maxSeconds = plan.maxSeconds ?? 90;
  if (!(maxSeconds > 0 && maxSeconds <= 180)) throw new VideoPlanError("The video can be at most 3 minutes long.");
  const clips = plan.clips.map((c, i) => fileIn(workDir, c, VIDEO_EXT, `Clip ${i + 1}`));
  const captions = plan.captions ? fileIn(workDir, plan.captions, /\.srt$/i, "The captions file") : null;
  const music = plan.music ? fileIn(workDir, plan.music, AUDIO_EXT, "The music file") : null;
  const output = fileIn(workDir, plan.output, /\.mp4$/i, "The output file");
  const volume = plan.musicVolumeDb ?? (plan.keepClipAudio ? -18 : -6);
  if (!(volume <= 0 && volume >= -40)) throw new VideoPlanError("Music volume must be between -40 and 0 dB.");

  const args = ["-hide_banner", "-nostdin", "-y", "-protocol_whitelist", "file,pipe"];
  for (const c of clips) args.push("-i", c);
  if (music) args.push("-stream_loop", "-1", "-i", music);

  const f: string[] = [];
  clips.forEach((_, i) => f.push(`[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30,format=yuv420p[v${i}]`));
  const n = clips.length;
  if (plan.keepClipAudio) {
    clips.forEach((_, i) => f.push(`[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`));
    f.push(`${clips.map((_, i) => `[v${i}][a${i}]`).join("")}concat=n=${n}:v=1:a=1[vcat][acat]`);
  } else {
    f.push(`${clips.map((_, i) => `[v${i}]`).join("")}concat=n=${n}:v=1:a=0[vcat]`);
  }
  // Captions: the SRT is plain text (captions.ts strips styling); the style is fixed here.
  f.push(captions ? `[vcat]subtitles=${captions}:force_style='FontName=Noto Sans,FontSize=14,Outline=2,Shadow=0,Alignment=2,MarginV=${plan.format === "reel" ? 90 : 40}'[vout]` : `[vcat]null[vout]`);
  let audioOut: string | null = null;
  if (music && plan.keepClipAudio) { f.push(`[${n}:a]volume=${volume}dB,aresample=48000,aformat=channel_layouts=stereo[m]`, `[acat][m]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]`); audioOut = "[aout]"; }
  else if (music) { f.push(`[${n}:a]volume=${volume}dB,afade=t=in:d=1[aout]`); audioOut = "[aout]"; }
  else if (plan.keepClipAudio) audioOut = "[acat]";

  args.push("-filter_complex", f.join(";"), "-map", "[vout]");
  if (audioOut) args.push("-map", audioOut, "-c:a", "aac", "-b:a", "128k");
  args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-movflags", "+faststart", "-t", String(maxSeconds));
  if (music) args.push("-shortest");
  args.push(output);
  return args;
}

export interface RunResult { ok: boolean; code: number | null; timedOut: boolean; stderrTail: string }
type Spawn = typeof nodeSpawn;

/** Runs FFmpeg with no shell, in the job folder, killing it at the time limit. Never throws for a failed encode. */
export function runFfmpeg(args: string[], workDir: string, opts: { timeoutMs?: number; bin?: string; spawn?: Spawn } = {}): Promise<RunResult> {
  const doSpawn = opts.spawn ?? nodeSpawn;
  return new Promise((done) => {
    const child = doSpawn(opts.bin ?? "ffmpeg", args, { cwd: workDir, shell: false, stdio: ["ignore", "ignore", "pipe"], env: { PATH: process.env.PATH ?? "/usr/bin:/bin" } });
    let tail = ""; let timedOut = false;
    child.stderr?.on("data", (d: Buffer) => { tail = (tail + d.toString()).slice(-4000); });
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGKILL"); }, opts.timeoutMs ?? 5 * 60_000);
    child.on("error", (err) => { clearTimeout(timer); done({ ok: false, code: null, timedOut, stderrTail: err.message }); });
    child.on("close", (code) => { clearTimeout(timer); done({ ok: code === 0 && !timedOut, code, timedOut, stderrTail: tail }); });
  });
}

