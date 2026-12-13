import { spawn } from "node:child_process";
import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { findTorrent } from "@/lib/engine";
import { localOrigin, probeDuration } from "@/lib/probe";

// HLS for Apple devices (iPhone/iPad Safari can't play MKV/HEVC or a chunked fMP4 pipe).
// - index.m3u8: a fixed-length VOD playlist built from the real duration.
// - segN.ts: ffmpeg converts just that 6s slice, reading only that part of the torrent file.
const SEG = 6;

export async function GET(req: NextRequest, ctx: { params: Promise<{ hash: string; index: string; name: string }> }) {
  const { hash, index, name } = await ctx.params;
  const t = await findTorrent(hash);
  const file = t?.files?.[Number(index)];
  if (!t || !file) return new Response("Not found", { status: 404 });

  const origin = localOrigin(req.nextUrl.port);
  const duration = await probeDuration(origin, hash, index);
  if (!duration) return new Response("Duration unknown yet", { status: 503 });

  if (name === "index.m3u8") {
    const n = Math.ceil(duration / SEG);
    let m = `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:${SEG}\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-PLAYLIST-TYPE:VOD\n`;
    for (let i = 0; i < n; i++) m += `#EXTINF:${Math.min(SEG, duration - i * SEG).toFixed(3)},\nseg${i}.ts\n`;
    m += "#EXT-X-ENDLIST\n";
    return new Response(m, { headers: { "content-type": "application/vnd.apple.mpegurl", "cache-control": "no-store" } });
  }

  const m = /^seg(\d+)\.ts$/.exec(name);
  if (!m) return new Response("Not found", { status: 404 });
  const i = Number(m[1]);
  const startAt = i * SEG;
  if (startAt >= duration) return new Response("Not found", { status: 404 });
  const len = Math.min(SEG, duration - startAt);

  const args = [
    "-hide_banner", "-loglevel", "error",
    "-ss", String(startAt),
    "-i", `${origin}/api/files/${hash}/${index}`,
    "-t", String(len),
    "-map", "0:v:0", "-map", "0:a:0?", "-sn",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
    "-force_key_frames", "0",
    "-c:a", "aac", "-ac", "2", "-b:a", "160k",
    "-output_ts_offset", String(startAt), "-muxdelay", "0", "-muxpreload", "0",
    "-f", "mpegts", "pipe:1",
  ];
  const ff = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "inherit"] });
  ff.on("error", () => ff.kill("SIGKILL"));
  req.signal.addEventListener("abort", () => ff.kill("SIGKILL"));
  return new Response(Readable.toWeb(ff.stdout) as unknown as ReadableStream, {
    headers: { "content-type": "video/mp2t", "cache-control": "no-store" },
  });
}
