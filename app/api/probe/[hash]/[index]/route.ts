import { spawn } from "node:child_process";
import type { NextRequest } from "next/server";
import { findTorrent } from "@/lib/engine";
import { playbackMode } from "@/lib/stream";

// Reads the start of a file with ffprobe to learn the real duration, so the player
// can show a full-length seekbar even when ffmpeg converts the stream on the fly.
export async function GET(req: NextRequest, ctx: { params: Promise<{ hash: string; index: string }> }) {
  const { hash, index } = await ctx.params;
  const t = await findTorrent(hash);
  const file = t?.files?.[Number(index)];
  if (!t || !file) return new Response("Not found", { status: 404 });

  const { native } = playbackMode(t.name, file.name);
  // read over the Range endpoint so ffprobe can find an index at the end of the file too
  const input = `http://127.0.0.1:${req.nextUrl.port || 3000}/api/files/${hash}/${index}`;
  const ff = spawn("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", input], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  const timer = setTimeout(() => ff.kill("SIGKILL"), 40_000);
  req.signal.addEventListener("abort", () => ff.kill("SIGKILL"));

  let out = "";
  ff.stdout.on("data", (c) => (out += c));
  await new Promise<void>((resolve) => ff.on("close", () => resolve()));
  clearTimeout(timer);

  const d = parseFloat(out);
  return Response.json({ duration: Number.isFinite(d) && d > 0 ? d : null, transcode: !native });
}
