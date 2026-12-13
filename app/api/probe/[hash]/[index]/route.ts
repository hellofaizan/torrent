import type { NextRequest } from "next/server";
import { findTorrent } from "@/lib/engine";
import { localOrigin, probeDuration } from "@/lib/probe";
import { playbackMode } from "@/lib/stream";

// Learns the real duration so the player can show a full-length seekbar even when
// the stream is converted on the fly.
export async function GET(req: NextRequest, ctx: { params: Promise<{ hash: string; index: string }> }) {
  const { hash, index } = await ctx.params;
  const t = await findTorrent(hash);
  const file = t?.files?.[Number(index)];
  if (!t || !file) return new Response("Not found", { status: 404 });

  const { native } = playbackMode(t.name, file.name);
  const duration = await probeDuration(localOrigin(req.nextUrl.port), hash, index);
  return Response.json({ duration, transcode: !native });
}
