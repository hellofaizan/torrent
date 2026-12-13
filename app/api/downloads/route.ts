import type { NextRequest } from "next/server";
import { addDownload, listStatuses, removeDownload, setPaused, keepDownload } from "@/lib/engine";

export async function GET() {
  return Response.json({ downloads: listStatuses() });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { infoHash?: string; name?: string; stream?: boolean } | null;
  if (!body?.infoHash) return Response.json({ error: "infoHash required" }, { status: 400 });
  try {
    await addDownload(body.infoHash, (body.name ?? "torrent").slice(0, 200), !!body.stream);
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  const hash = req.nextUrl.searchParams.get("hash");
  if (!hash) return Response.json({ error: "hash required" }, { status: 400 });
  const del = req.nextUrl.searchParams.get("deleteFiles") === "1";
  await removeDownload(hash, del);
  return Response.json({ ok: true });
}

export async function PATCH(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { infoHash?: string; action?: string } | null;
  if (!body?.infoHash || (body.action !== "pause" && body.action !== "resume" && body.action !== "keep")) {
    return Response.json({ error: "infoHash and action (pause|resume|keep) required" }, { status: 400 });
  }
  try {
    if (body.action === "keep") await keepDownload(body.infoHash);
    else await setPaused(body.infoHash, body.action === "pause");
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 404 });
  }
}
