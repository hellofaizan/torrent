import type { NextRequest } from "next/server";

const cache = new Map<string, string | null>();
const MEDIA: Record<string, string> = {
  movies: "movie", tv: "tvShow", books: "ebook", audio: "album", apps: "software", games: "software", all: "movie",
};

function cleanTitle(name: string): string {
  let n = name.replace(/[._]/g, " ").replace(/\[.*?\]|\(.*?\)/g, " ");
  const cut = n.search(/\b(19[2-9]\d|20[0-4]\d|2160p|1080p|720p|480p|S\d{1,2}E?\d*|pdf|epub|mobi|bluray|webrip|web-?dl|hdrip|x264|x265)\b/i);
  if (cut > 2) n = n.slice(0, cut);
  return n.replace(/\s+/g, " ").replace(/-\s*\w+$/, "").trim().slice(0, 80);
}

async function lookup(name: string, cat: string): Promise<string | null> {
  const term = cleanTitle(name);
  if (term.length < 2) return null;
  const media = MEDIA[cat] ?? "movie";
  if (cat === "movies" || cat === "tv" || cat === "all") {
    for (const host of ["yts.rs", "yts.mx"]) {
      try {
        const r = await fetch(
          `https://${host}/api/v2/list_movies.json?query_term=${encodeURIComponent(term)}&limit=1`,
          { signal: AbortSignal.timeout(6000) },
        );
        const j = (await r.json()) as { data?: { movies?: { medium_cover_image?: string }[] } };
        const img = j.data?.movies?.[0]?.medium_cover_image;
        if (img) return img;
        break;
      } catch {}
    }
  }
  const res = await fetch(
    `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=${media}&limit=1`,
    { signal: AbortSignal.timeout(6000) },
  );
  if (!res.ok) return null;
  const j = (await res.json()) as { results?: { artworkUrl100?: string }[] };
  const art = j.results?.[0]?.artworkUrl100;
  return art ? art.replace("100x100", "400x400") : null;
}

export async function GET(req: NextRequest) {
  const name = req.nextUrl.searchParams.get("name") ?? "";
  const cat = req.nextUrl.searchParams.get("cat") ?? "all";
  const key = `${cat}:${name}`;
  if (!cache.has(key)) {
    try {
      cache.set(key, await lookup(name, cat));
    } catch {
      return Response.json({ url: null });
    }
  }
  return Response.json({ url: cache.get(key) ?? null });
}
