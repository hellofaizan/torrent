import type { NextRequest } from "next/server";
import { findTorrent } from "@/lib/engine";

// Streams a file from an active torrent to the browser (supports Range => video seeking / resume).
export async function GET(req: NextRequest, ctx: { params: Promise<{ hash: string; index: string }> }) {
  const { hash, index } = await ctx.params;
  const t = await findTorrent(hash);
  const file = t?.files?.[Number(index)];
  if (!t || !file) return new Response("Not found", { status: 404 });

  const size = file.length;
  const range = req.headers.get("range");
  let start = 0;
  let end = size - 1;
  let status = 200;
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m) {
      if (m[1]) start = Number(m[1]);
      if (m[2]) end = Number(m[2]);
      if (!m[1] && m[2]) {
        start = Math.max(0, size - Number(m[2]));
        end = size - 1;
      }
      if (start > end || start >= size) {
        return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
      }
      end = Math.min(end, size - 1);
      status = 206;
    }
  }

  const name = file.name.replace(/[^\w.\- ()\[\]]+/g, "_");
  const asDownload = req.nextUrl.searchParams.get("download") === "1";
  const headers: Record<string, string> = {
    "content-type": file.type || "application/octet-stream",
    "accept-ranges": "bytes",
    "content-length": String(end - start + 1),
    "content-disposition": `${asDownload ? "attachment" : "inline"}; filename="${name}"`,
  };
  if (status === 206) headers["content-range"] = `bytes ${start}-${end}/${size}`;

  return new Response(file.stream({ start, end }) as unknown as ReadableStream, { status, headers });
}
