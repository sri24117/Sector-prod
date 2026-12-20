// Caption file (SRT) for the Pro video step, timed from the script's own words. Deterministic.

export interface CaptionOptions { wordsPerSecond?: number; minSeconds?: number; maxChars?: number; startSeconds?: number }
export interface Caption { start: number; end: number; text: string }

/** Splits each script line into captions of at most maxChars and times them by reading speed. */
export function timeCaptions(scriptLines: readonly string[], opts: CaptionOptions = {}): Caption[] {
  const wps = opts.wordsPerSecond ?? 2.5, min = opts.minSeconds ?? 1.5, maxChars = opts.maxChars ?? 42;
  const out: Caption[] = [];
  let t = opts.startSeconds ?? 0;
  for (const raw of scriptLines) {
    const words = raw.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
    let chunk: string[] = [];
    const flush = () => {
      if (!chunk.length) return;
      const dur = Math.max(min, chunk.length / wps);
      out.push({ start: t, end: t + dur, text: chunk.join(" ") });
      t += dur; chunk = [];
    };
    for (const w of words) {
      if (chunk.length && [...[...chunk, w].join(" ")].length > maxChars) flush();
      chunk.push(w);
    }
    flush();
  }
  return out;
}

const stamp = (s: number) => {
  const ms = Math.round(s * 1000);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

/** SRT text. Caption text is plain: SRT tags and braces (ASS overrides) are removed so a script cannot restyle the video. */
export function toSrt(captions: readonly Caption[]): string {
  return captions.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text.replace(/[<>{}\\]/g, "")}\n`).join("\n");
}
