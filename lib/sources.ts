import { parseDetails } from "./parse";
import type { Category, TorrentResult } from "./types";

const TIMEOUT = 8000;

async function getJson<T>(url: string, retries = 1): Promise<T> {
  try {
    return await getJsonOnce<T>(url);
  } catch (e) {
    if (retries > 0) return getJson<T>(url, retries - 1);
    throw e;
  }
}

async function getJsonOnce<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT),
    headers: { "user-agent": "Mozilla/5.0 torrent-finder" },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json() as Promise<T>;
}

const APIBAY_CATS: Record<Category, string> = {
  all: "0",
  audio: "100",
  movies: "201",
  tv: "205",
  apps: "300",
  games: "400",
  books: "601",
};

const CAT_NAMES: Record<string, string> = {
  "1": "Audio", "2": "Video", "3": "Apps", "4": "Games", "5": "Adult", "6": "Other",
};
const SUB_NAMES: Record<string, string> = {
  "201": "Movies", "202": "Movies (DVD)", "205": "TV", "207": "HD Movies", "208": "HD TV",
  "209": "3D", "301": "Windows", "302": "Mac", "303": "UNIX", "401": "PC Games",
  "601": "E-books", "602": "Comics", "603": "Pictures", "604": "Covers", "605": "Physibles",
  "101": "Music", "102": "Audio books", "104": "FLAC",
};

interface ApibayRow {
  id: string; name: string; info_hash: string; leechers: string; seeders: string;
  size: string; num_files: string; added: string; category: string; imdb?: string;
}

async function apibay(q: string, cat: Category): Promise<TorrentResult[]> {
  const rows = await getJson<ApibayRow[]>(
    `https://apibay.org/q.php?q=${encodeURIComponent(q)}&cat=${APIBAY_CATS[cat]}`,
  );
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r) => r.info_hash && !/^0+$/.test(r.info_hash) && !r.category.startsWith("5"))
    .map((r) => {
      const isBook = r.category.startsWith("6");
      return {
        id: `tpb-${r.id}`,
        name: r.name,
        infoHash: r.info_hash.toLowerCase(),
        size: Number(r.size),
        seeders: Number(r.seeders),
        leechers: Number(r.leechers),
        files: Number(r.num_files) || null,
        added: Number(r.added) || null,
        source: "ApiBay",
        category: SUB_NAMES[r.category] ?? CAT_NAMES[r.category[0]] ?? "Other",
        details: parseDetails(r.name, isBook),
        imdb: r.imdb || undefined,
      } satisfies TorrentResult;
    });
}

const YTS_HOSTS = ["yts.rs", "yts.mx", "yts.lt", "yts.am"];

interface YtsMovie {
  title: string; year: number; rating?: number; runtime?: number; genres?: string[];
  language?: string; imdb_code?: string; medium_cover_image?: string;
  date_uploaded?: string;
  torrents?: { hash: string; quality: string; type?: string; size_bytes: number; seeds: number; peers: number; video_codec?: string; audio_channels?: string }[];
}

async function yts(q: string): Promise<TorrentResult[]> {
  // ask every mirror at once and take the first that answers (mirrors are often down)
  const j = await Promise.any(
    YTS_HOSTS.map((host) =>
      getJson<{ data?: { movies?: YtsMovie[] } }>(
        `https://${host}/api/v2/list_movies.json?query_term=${encodeURIComponent(q)}&limit=20`,
        0,
      ),
    ),
  );
  const out: TorrentResult[] = [];
  for (const m of j.data?.movies ?? []) {
    for (const t of m.torrents ?? []) {
      const name = `${m.title} (${m.year}) [${t.quality}] [${t.type ?? "web"}] [YTS]`;
      const base = parseDetails(name);
      out.push({
        id: `yts-${t.hash}`,
        name,
        infoHash: t.hash.toLowerCase(),
        size: t.size_bytes,
        seeders: t.seeds,
        leechers: t.peers,
        files: null,
        added: m.date_uploaded ? Math.floor(Date.parse(m.date_uploaded) / 1000) : null,
        source: "YTS",
        category: "Movies",
        details: {
          ...base,
          quality: t.quality === "2160p" ? "4K" : t.quality,
          codec: t.video_codec === "x265" ? "HEVC" : base.codec ?? "H.264",
          audio: t.audio_channels ? `AAC ${t.audio_channels}` : base.audio,
          languages: [langName(m.language)],
          year: m.year,
        },
        poster: m.medium_cover_image,
        year: m.year,
        rating: m.rating,
        runtime: m.runtime,
        genres: m.genres,
        imdb: m.imdb_code,
      });
    }
  }
  return out;
}

function langName(code?: string): string {
  if (!code) return "English";
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export interface SearchOutcome {
  results: TorrentResult[];
  errors: string[];
}

export async function searchAll(q: string, cat: Category): Promise<SearchOutcome> {
  const jobs: [string, Promise<TorrentResult[]>][] = [["ApiBay", apibay(q, cat)]];
  if (cat === "all" || cat === "movies") jobs.push(["YTS", yts(q)]);
  const settled = await Promise.allSettled(jobs.map(([, p]) => p));
  const errors: string[] = [];
  const map = new Map<string, TorrentResult>();
  settled.forEach((s, i) => {
    if (s.status === "rejected") {
      errors.push(`${jobs[i][0]} unavailable`);
      return;
    }
    for (const r of s.value) {
      const prev = map.get(r.infoHash);
      // prefer entries with poster/metadata, else more seeders
      if (!prev || (r.poster && !prev.poster) || (!prev.poster && r.seeders > prev.seeders)) {
        map.set(r.infoHash, r);
      }
    }
  });
  const results = [...map.values()].sort((a, b) => b.seeders - a.seeders);
  return { results, errors };
}
