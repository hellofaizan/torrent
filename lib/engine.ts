import path from "node:path";
import WebTorrent from "webtorrent";
import { magnetFor, refreshTrackers } from "./trackers";
import type { DownloadStatus } from "./types";

export const DOWNLOAD_DIR = process.env.DOWNLOAD_DIR ?? path.join(process.cwd(), "downloads");

type Client = InstanceType<typeof WebTorrent>;
type TorrentT = ReturnType<Client["add"]>;

const g = globalThis as unknown as {
  __wt?: Client;
  __wtErrors?: Map<string, string>;
  __wtStreaming?: Set<string>;
};

const VIDEO_RE = /\.(mp4|mkv|webm|mov|m4v|avi|ts)$/i;

export function getClient(): Client {
  if (!g.__wt) {
    g.__wtErrors = new Map();
    g.__wtStreaming = new Set();
    g.__wt = new WebTorrent({
      maxConns: 500, // more peers per torrent => faster
      dht: true,
      lsd: true,
      utp: true,
      downloadLimit: -1,
      uploadLimit: -1,
    });
    g.__wt.on("error", (e) => console.error("[webtorrent]", e));
  }
  return g.__wt;
}

export async function findTorrent(infoHash: string): Promise<TorrentT | undefined> {
  const t = await getClient().get(infoHash.toLowerCase());
  return (t as TorrentT | null) ?? undefined;
}

export async function addDownload(infoHash: string, name: string, stream = false): Promise<void> {
  const hash = infoHash.toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(hash)) throw new Error("Invalid info hash");
  if (await findTorrent(hash)) return;
  if (stream) g.__wtStreaming?.add(hash);
  await refreshTrackers();
  const t = getClient().add(magnetFor(hash, name), { path: DOWNLOAD_DIR });
  if (stream) {
    // streaming: only fetch the main video (largest video file), not the whole torrent
    t.on("ready", (() => {
      if (!g.__wtStreaming?.has(hash)) return;
      const videos = t.files.filter((f) => VIDEO_RE.test(f.name));
      const main = (videos.length ? videos : t.files).reduce((a, b) => (b.length > a.length ? b : a));
      t.deselect(0, t.pieces.length - 1, 0);
      main.select();
    }) as never);
  }
  // keep hunting for peers: re-announce every 30s while the torrent is slow/incomplete
  const timer = setInterval(() => {
    if (t.done || t.destroyed) return clearInterval(timer);
    if (t.paused) return;
    if (t.numPeers < 50) (t as unknown as { discovery?: { tracker?: { update(): void } } }).discovery?.tracker?.update();
  }, 30_000);
  t.on("error", ((e: Error | string) => {
    g.__wtErrors?.set(hash, String(e instanceof Error ? e.message : e));
  }) as never);
}

export async function removeDownload(infoHash: string, deleteFiles: boolean): Promise<void> {
  const t = await findTorrent(infoHash);
  if (t) await getClient().remove(t, { destroyStore: deleteFiles });
  g.__wtErrors?.delete(infoHash.toLowerCase());
  g.__wtStreaming?.delete(infoHash.toLowerCase());
}

/** Stop streaming-only mode and download every file in the torrent. */
export async function keepDownload(infoHash: string): Promise<void> {
  const t = await findTorrent(infoHash);
  if (!t) throw new Error("Torrent not found");
  g.__wtStreaming?.delete(t.infoHash);
  for (const f of t.files) f.select();
}

export async function setPaused(infoHash: string, paused: boolean): Promise<void> {
  const t = await findTorrent(infoHash);
  if (!t) throw new Error("Torrent not found");
  if (paused) {
    t.pause();
    for (const w of [...t.wires]) w.destroy(); // stop traffic immediately
  } else {
    t.resume();
    (t as unknown as { discovery?: { tracker?: { update(): void } } }).discovery?.tracker?.update();
  }
}

export function listStatuses(): DownloadStatus[] {
  const c = getClient();
  const list: DownloadStatus[] = c.torrents.map((t: TorrentT) => ({
    infoHash: t.infoHash,
    name: t.name || "Fetching metadata…",
    progress: t.progress || 0,
    downloadSpeed: t.downloadSpeed || 0,
    uploadSpeed: t.uploadSpeed || 0,
    peers: t.numPeers || 0,
    downloaded: t.downloaded || 0,
    length: t.length || 0,
    timeRemaining: Number.isFinite(t.timeRemaining) ? t.timeRemaining : 0,
    done: !!t.done,
    ready: !!t.ready,
    paused: !!t.paused,
    streaming: !!g.__wtStreaming?.has(t.infoHash),
    error: g.__wtErrors?.get(t.infoHash),
    path: t.path ?? DOWNLOAD_DIR,
    files: (t.files ?? []).map((f, index) => ({
      index,
      name: f.path,
      length: f.length,
      progress: f.progress || 0,
    })),
  }));
  // surface errors for torrents already destroyed
  for (const [hash, error] of g.__wtErrors ?? []) {
    if (!list.some((s) => s.infoHash === hash)) {
      list.push({
        infoHash: hash, name: "Failed", progress: 0, downloadSpeed: 0, uploadSpeed: 0,
        peers: 0, downloaded: 0, length: 0, timeRemaining: 0, done: false, ready: false, paused: false, streaming: false,
        error, path: DOWNLOAD_DIR, files: [],
      });
    }
  }
  return list;
}
