import { spawn } from "node:child_process";
import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { findTorrent } from "@/lib/engine";
import { localOrigin } from "@/lib/probe";
import { playbackMode } from "@/lib/stream";

// Plays a torrent file in the browser while it downloads.
// - MP4/WebM with H.264: served directly (HTTP Range => seeking works).
// - MKV/AVI/HEVC/etc.: converted on the fly to fragmented MP4 with ffmpeg.
//   ffmpeg reads the file over our own Range-enabled /api/files endpoint, so it can use the
//   container's index to jump straight to ?start=SECONDS and the torrent only fetches that part.
export async function GET(req: NextRequest, ctx: { params: Promise<{ hash: string; index: string }> }) {
  const { hash, index } = await ctx.params;
  const t = await findTorrent(hash);
  const file = t?.files?.[Number(index)];
  if (!t || !file) return new Response("Not found", { status: 404 });

  const { native, copyVideo } = playbackMode(t.name, file.name);
  if (native && req.nextUrl.searchParams.get("mode") !== "transcode") {
    // relative redirect: req.url holds the bind address (0.0.0.0), which remote browsers can't reach
    return new Response(null, { status: 307, headers: { location: `/api/files/${hash}/${index}` } });
  }
  const start = Math.max(0, Number(req.nextUrl.searchParams.get("start")) || 0);
  const input = `${localOrigin(req.nextUrl.port)}/api/files/${hash}/${index}`;

  const args = [
    "-hide_banner", "-loglevel", "error",
    ...(start > 0 ? ["-ss", String(start)] : []), // input-side seek: uses the file index + byte ranges
    "-i", input,
    "-map", "0:v:0", "-map", "0:a:0?", "-sn",
    ...(copyVideo
      ? ["-c:v", "copy"]
      : ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p"]),
    "-c:a", "aac", "-ac", "2", "-b:a", "160k",
    "-movflags", "frag_keyframe+empty_moov+default_base_moof",
    "-f", "mp4", "pipe:1",
  ];
  const ff = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "inherit"] });
  ff.on("error", () => ff.kill("SIGKILL"));
  req.signal.addEventListener("abort", () => ff.kill("SIGKILL"));

  return new Response(Readable.toWeb(ff.stdout) as unknown as ReadableStream, {
    headers: { "content-type": "video/mp4", "cache-control": "no-store" },
  });
}
