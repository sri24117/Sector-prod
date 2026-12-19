import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, statSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fillSvgTemplate, wrapText, TemplateError, type Slot } from "../src/media/svg-template.js";
import { timeCaptions, toSrt } from "../src/media/captions.js";
import { buildFfmpegArgs, runFfmpeg, VideoPlanError } from "../src/media/ffmpeg.js";
import { figmaGateway, normalizeNodeId, FigmaError } from "../../../packages/connectors/src/figma/index.js";

// A frame as Figma exports it with svg_include_id=true and svg_outline_text=false.
const TEMPLATE = `<svg width="1080" height="1080" viewBox="0 0 1080 1080" fill="none" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
<rect width="1080" height="1080" fill="url(#paint0)"/>
<text id="headline" fill="white" font-family="Newsreader" font-size="64"><tspan x="80" y="300">Old headline</tspan><tspan x="80" y="380">second line</tspan></text>
<text id="cta" fill="white" font-size="32"><tspan x="80" y="900">Donate</tspan></text>
<rect id="logo" x="860" y="60" width="160" height="80" fill="#D9D9D9"/>
<defs><linearGradient id="paint0"><stop stop-color="#0B6B48"/></linearGradient></defs></svg>`;
const SLOTS: Slot[] = [{ id: "headline", kind: "text", maxCharsPerLine: 20, maxLines: 3 }, { id: "cta", kind: "text", maxCharsPerLine: 24, maxLines: 1 }, { id: "logo", kind: "image" }];
const LOGO = "data:image/png;base64,iVBORw0KGgo=";

describe("design template", () => {
  it("fills text slots line by line and swaps the logo rectangle for the image", () => {
    const out = fillSvgTemplate(TEMPLATE, SLOTS, { headline: "Every child can read by ten", cta: "Give ₹500 today", logo: LOGO });
    expect(out).toContain(`<tspan x="80" y="300">Every child can read</tspan><tspan x="80" y="380">by ten</tspan>`);
    expect(out).toContain(`<tspan x="80" y="900">Give ₹500 today</tspan>`);
    expect(out).toContain(`<image id="logo" x="860" y="60" width="160" height="80" preserveAspectRatio="xMidYMid meet" href="${LOGO}"/>`);
    expect(out).not.toContain("Old headline");
  });

  it("refuses text that does not fit instead of overflowing it", () => {
    expect(() => fillSvgTemplate(TEMPLATE, SLOTS, { headline: "word ".repeat(30), cta: "Donate", logo: LOGO })).toThrow(/too long/);
    expect(wrapText("supercalifragilisticexpialidocious", 10, 3)).toBeNull();
  });

  it("escapes text and refuses unsafe templates, missing slots and non-image logos", () => {
    const out = fillSvgTemplate(TEMPLATE, SLOTS, { headline: `<script>x</script>`, cta: "A & B", logo: LOGO });
    expect(out).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(out).toContain("A &amp; B");
    for (const bad of [`<svg><script>alert(1)</script></svg>`, `<svg><image href="https://evil.example/x.png"/></svg>`, `<svg><rect onload="x"/></svg>`, `<svg><style>@import url(https://x)</style></svg>`])
      expect(() => fillSvgTemplate(bad, [], {})).toThrow(TemplateError);
    expect(() => fillSvgTemplate(TEMPLATE, [{ id: "body", kind: "text", maxCharsPerLine: 10, maxLines: 1 }], { body: "Hi" })).toThrow(/no text layer named body/);
    expect(() => fillSvgTemplate(TEMPLATE, SLOTS, { headline: "Hi", cta: "Go", logo: "data:image/svg+xml;base64,PHN2Zz4=" })).toThrow(/PNG, JPEG or WebP/);
    expect(() => fillSvgTemplate(TEMPLATE, SLOTS, { headline: "Hi", logo: LOGO })).toThrow(/No value for cta/);
  });
});

describe("captions", () => {
  it("splits long lines and times them by reading speed", () => {
    const caps = timeCaptions(["Every child in our twelve villages now has a reading circle every week.", "Thank you."], { wordsPerSecond: 2.5, minSeconds: 1.5, maxChars: 42 });
    expect(caps.map((c) => c.text)).toEqual(["Every child in our twelve villages now has", "a reading circle every week.", "Thank you."]);
    expect(caps[0]!.end - caps[0]!.start).toBeCloseTo(3.2);
    expect(caps[2]!.end - caps[2]!.start).toBe(1.5);
    const srt = toSrt(caps);
    expect(srt.startsWith("1\n00:00:00,000 --> 00:00:03,200\nEvery child in our twelve villages now has\n")).toBe(true);
    expect(toSrt([{ start: 0, end: 1, text: "{\\b1}<i>x</i>" }])).toContain("b1ix/i");
  });
});

describe("ffmpeg plan", () => {
  it("builds a no-shell, file-only argument list", () => {
    const args = buildFfmpegArgs({ clips: ["clip-1.mp4", "clip-2.mov"], captions: "captions.srt", music: "music.mp3", format: "reel", output: "out.mp4" }, "/work/job-1");
    expect(args.slice(0, 5)).toEqual(["-hide_banner", "-nostdin", "-y", "-protocol_whitelist", "file,pipe"]);
    expect(args).toContain("-stream_loop");
    const graph = args[args.indexOf("-filter_complex") + 1]!;
    expect(graph).toContain("scale=1080:1920");
    expect(graph).toContain("concat=n=2:v=1:a=0[vcat]");
    expect(graph).toContain("[vcat]subtitles=captions.srt");
    expect(graph).toContain("[2:a]volume=-6dB");
    expect(args.at(-1)).toBe("out.mp4");
  });

  it("refuses paths, URLs, wrong types and silly lengths", () => {
    const base = { clips: ["a.mp4"], format: "square" as const, output: "o.mp4" };
    for (const clips of [["../etc/passwd.mp4"], ["/abs/a.mp4"], ["https://x.example/a.mp4"], ["a.txt"], ["sub/a.mp4"], []]) expect(() => buildFfmpegArgs({ ...base, clips }, "/work/j")).toThrow(VideoPlanError);
    expect(() => buildFfmpegArgs({ ...base, captions: "c.ass" }, "/work/j")).toThrow(VideoPlanError);
    expect(() => buildFfmpegArgs({ ...base, maxSeconds: 999 }, "/work/j")).toThrow(VideoPlanError);
    expect(() => buildFfmpegArgs(base, "relative/dir")).toThrow(VideoPlanError);
  });

  const hasFfmpeg = spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout?.includes("subtitles") ?? false;
  (hasFfmpeg ? it : it.skip)("really encodes two clips with captions and music (needs ffmpeg with libass)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sector-media-"));
    try {
      for (const [name, src] of [["clip-1.mp4", "testsrc=size=640x360:rate=30:duration=2"], ["clip-2.mp4", "testsrc2=size=360x640:rate=30:duration=2"]] as const)
        expect(spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", src, "-pix_fmt", "yuv420p", name], { cwd: dir }).status).toBe(0);
      expect(spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=1", "music.mp3"], { cwd: dir }).status).toBe(0);
      writeFileSync(join(dir, "captions.srt"), toSrt(timeCaptions(["Reading circles in twelve villages.", "Thank you."])));
      const res = await runFfmpeg(buildFfmpegArgs({ clips: ["clip-1.mp4", "clip-2.mp4"], captions: "captions.srt", music: "music.mp3", format: "square", output: "out.mp4", maxSeconds: 10 }, dir), dir, { timeoutMs: 60_000 });
      expect(res.ok, res.stderrTail).toBe(true);
      expect(statSync(join(dir, "out.mp4")).size).toBeGreaterThan(1000);
      const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type,width,height", "-of", "csv=p=0", "out.mp4"], { cwd: dir, encoding: "utf8" }).stdout;
      expect(probe).toContain("video,1080,1080");
      expect(probe).toContain("audio");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 90_000);
});

describe("figma connector (no network: a fake fetch)", () => {
  type Call = { url: string; headers?: Record<string, string> };
  const fake = (exportUrl: string, svg = "<svg></svg>") => {
    const calls: Call[] = [];
    const fetch = async (url: string, init: { headers?: Record<string, string> }) => {
      calls.push({ url, headers: init.headers });
      const body = url.startsWith("https://api.figma.com/") ? { images: { "12:34": exportUrl } } : null;
      return { ok: true, status: 200, json: async () => body, text: async () => svg, headers: { get: () => null } };
    };
    return { calls, gw: figmaGateway({ token: "test-token", fetch }) };
  };

  it("asks for an SVG with layer ids and downloads it without sending the token", async () => {
    const { calls, gw } = fake("https://figma-alpha-api.s3.us-west-2.amazonaws.com/images/abc");
    expect(await gw.exportFrameSvg({ fileKey: "AbCdEf123456", nodeId: "12-34" })).toBe("<svg></svg>");
    expect(calls[0]!.url).toContain("/v1/images/AbCdEf123456?ids=12%3A34&format=svg&svg_include_id=true&svg_outline_text=false");
    expect(calls[0]!.headers).toEqual({ "X-Figma-Token": "test-token" });
    expect(calls[1]!.headers).toEqual({});
  });

  it("refuses export addresses that are not Figma's, bad ids and non-SVG files", async () => {
    await expect(fake("https://evil.example/x.svg").gw.exportFrameSvg({ fileKey: "AbCdEf123456", nodeId: "12:34" })).rejects.toThrow(/does not trust/);
    await expect(fake("http://figma-alpha-api.s3.us-west-2.amazonaws.com/x").gw.exportFrameSvg({ fileKey: "AbCdEf123456", nodeId: "12:34" })).rejects.toThrow(/does not trust/);
    await expect(fake("https://www.figma.com/x", "<html></html>").gw.exportFrameSvg({ fileKey: "AbCdEf123456", nodeId: "12:34" })).rejects.toThrow(/not an SVG/);
    await expect(fake("https://www.figma.com/x").gw.exportFrameSvg({ fileKey: "../../x", nodeId: "12:34" })).rejects.toThrow(FigmaError);
    expect(normalizeNodeId("1:2")).toBe("1:2");
    expect(normalizeNodeId("1:2;3")).toBeNull();
  });
});
