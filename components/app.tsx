"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown, ArrowDownToLine, ArrowUp, BookOpen, Check, Clapperboard, Copy, Download, ExternalLink,
  HardDrive, Magnet, Maximize, Minimize, Music, Pause, Play, Search, Star, Trash2, Volume2, VolumeX, X, Eye,
} from "lucide-react";
import { formatBytes } from "@/lib/parse";
import { magnetFor } from "@/lib/trackers";
import type { Category, DownloadStatus, TorrentResult } from "@/lib/types";

const CATEGORIES: { id: Category; label: string }[] = [
  { id: "all", label: "All" },
  { id: "movies", label: "Movies" },
  { id: "tv", label: "TV" },
  { id: "books", label: "Books & PDFs" },
  { id: "audio", label: "Music" },
  { id: "apps", label: "Apps" },
  { id: "games", label: "Games" },
];

type Sort = "seeders" | "size" | "newest";

const fmtSpeed = (n: number) => `${formatBytes(n)}/s`;
const fmtEta = (ms: number) => {
  if (!ms || !Number.isFinite(ms)) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
};
const fmtDate = (t: number | null) =>
  t ? new Date(t * 1000).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "—";
const isVideo = (n: string) => /\.(mp4|mkv|webm|mov|m4v|avi|ts)$/i.test(n);
const canStream = (r: TorrentResult) => /movie|tv|video|3d/i.test(r.category);

export default function App() {
  const [tab, setTab] = useState<"search" | "downloads" | "watchlist">("search");
  const [watch, setWatch] = useState<WatchItem[]>([]);
  const [playing, setPlaying] = useState<{ hash: string; name: string } | null>(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<Category>("all");
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [results, setResults] = useState<TorrentResult[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>("seeders");
  const [quality, setQuality] = useState("");
  const [language, setLanguage] = useState("");
  const [selected, setSelected] = useState<TorrentResult | null>(null);
  const [downloads, setDownloads] = useState<DownloadStatus[]>([]);
  const abort = useRef<AbortController | null>(null);

  const search = useCallback(
    async (query: string, category: Category) => {
      if (query.trim().length < 2) return;
      abort.current?.abort();
      const ac = new AbortController();
      abort.current = ac;
      setLoading(true);
      setTab("search");
      try {
        const r = await fetch(`/api/search?q=${encodeURIComponent(query)}&cat=${category}`, { signal: ac.signal });
        const j = await r.json();
        setResults(j.results ?? []);
        setErrors(j.errors ?? []);
        setQuality("");
        setLanguage("");
        setSearched(true);
      } catch (e) {
        if ((e as Error).name !== "AbortError") setErrors(["Search failed"]);
      } finally {
        if (abort.current === ac) setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    // read after mount (not during render) to avoid a server/client hydration mismatch
    const t = setTimeout(() => {
      try {
        setWatch(JSON.parse(localStorage.getItem("watchlist") ?? "[]"));
      } catch {}
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const saveWatch = (w: WatchItem[]) => {
    setWatch(w);
    try {
      localStorage.setItem("watchlist", JSON.stringify(w));
    } catch {}
  };
  const watching = watch.some((w) => w.q.toLowerCase() === q.trim().toLowerCase() && w.cat === cat);
  const toggleWatch = () => {
    const key = q.trim();
    if (key.length < 2) return;
    if (watching) saveWatch(watch.filter((w) => !(w.q.toLowerCase() === key.toLowerCase() && w.cat === cat)));
    else saveWatch([...watch, { q: key, cat, seen: Math.max(0, ...results.map((r) => r.added ?? 0)) }]);
  };

  // poll downloads
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const r = await fetch("/api/downloads", { cache: "no-store" });
        const j = await r.json();
        if (!stop) setDownloads(j.downloads ?? []);
      } catch {}
    };
    tick();
    const id = setInterval(tick, 1200);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, []);

  const startDownload = async (t: TorrentResult) => {
    await fetch("/api/downloads", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ infoHash: t.infoHash, name: t.name }),
    });
    setSelected(null);
    setTab("downloads");
  };

  const startStream = async (t: TorrentResult) => {
    await fetch("/api/downloads", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ infoHash: t.infoHash, name: t.name, stream: true }),
    });
    setSelected(null);
    setPlaying({ hash: t.infoHash, name: t.name });
  };

  const closePlayer = async () => {
    const p = playing;
    setPlaying(null);
    // a stream-only torrent that wasn't kept is removed along with its temp files
    const d = downloads.find((x) => x.infoHash === p?.hash);
    if (p && d?.streaming) await removeDownload(p.hash, true);
  };

  const keepPlaying = async (hash: string) => {
    await fetch("/api/downloads", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ infoHash: hash, action: "keep" }),
    });
  };

  const togglePause = async (hash: string, paused: boolean) => {
    setDownloads((d) => d.map((x) => (x.infoHash === hash ? { ...x, paused: !paused, downloadSpeed: 0 } : x)));
    await fetch("/api/downloads", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ infoHash: hash, action: paused ? "resume" : "pause" }),
    });
  };

  const removeDownload = async (hash: string, deleteFiles: boolean) => {
    await fetch(`/api/downloads?hash=${hash}&deleteFiles=${deleteFiles ? 1 : 0}`, { method: "DELETE" });
    setDownloads((d) => d.filter((x) => x.infoHash !== hash));
  };

  const qualities = useMemo(() => [...new Set(results.map((r) => r.details.quality).filter(Boolean))] as string[], [results]);
  const languages = useMemo(() => [...new Set(results.flatMap((r) => r.details.languages))].sort(), [results]);

  const shown = useMemo(() => {
    const f = results.filter(
      (r) =>
        (!quality || r.details.quality === quality) &&
        (!language || r.details.languages.includes(language)),
    );
    return [...f].sort((a, b) =>
      sort === "seeders" ? b.seeders - a.seeders : sort === "size" ? b.size - a.size : (b.added ?? 0) - (a.added ?? 0),
    );
  }, [results, quality, language, sort]);

  const active = downloads.filter((d) => !d.done).length;
  const totalSpeed = downloads.reduce((s, d) => s + d.downloadSpeed, 0);

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#0b0d12] text-zinc-100">
      <header className="sticky top-0 z-20 border-b border-white/5 bg-[#0b0d12]/85 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-3 py-3 sm:gap-4 sm:px-4">
          <div className="flex shrink-0 items-center gap-2 text-lg font-semibold tracking-tight max-[420px]:[&>span:last-child]:hidden">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-emerald-400 to-cyan-500 text-black"><ArrowDownToLine size={18} strokeWidth={2.5} /></span>
            Torrent<span className="text-emerald-400">Finder</span>
          </div>
          <nav className="ml-auto flex min-w-0 gap-0.5 text-sm sm:gap-1">
            <button onClick={() => setTab("search")} aria-label="Search" className={`rounded-md px-2.5 py-1.5 sm:px-3 ${tab === "search" ? "bg-white/10" : "text-zinc-400 hover:text-white"}`}>
              <Search size={15} className="inline -mt-0.5 sm:mr-1.5" /><span className="hidden sm:inline">Search</span>
            </button>
            <button onClick={() => setTab("watchlist")} aria-label="Watchlist" className={`rounded-md px-2.5 py-1.5 sm:px-3 ${tab === "watchlist" ? "bg-white/10" : "text-zinc-400 hover:text-white"}`}>
              <Eye size={15} className="inline -mt-0.5 sm:mr-1.5" /><span className="hidden sm:inline">Watchlist</span>{watch.length > 0 ? <span className="ml-1">{watch.length}</span> : null}
            </button>
            <button onClick={() => setTab("downloads")} aria-label="Downloads" className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 sm:gap-2 sm:px-3 ${tab === "downloads" ? "bg-white/10" : "text-zinc-400 hover:text-white"}`}>
              <Download size={15} /><span className="hidden sm:inline">Downloads</span>
              {downloads.length > 0 && (
                <span className="rounded-full bg-emerald-500/20 px-2 text-xs text-emerald-300">
                  {active > 0 ? `${active} · ${fmtSpeed(totalSpeed)}` : downloads.length}
                </span>
              )}
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-20">
        {tab === "search" && (
          <>
            <section className={`transition-all ${searched ? "pt-6" : "pt-24"}`}>
              {!searched && (
                <div className="mb-8 text-center">
                  <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Find it. Download it.</h1>
                  <p className="mt-3 text-zinc-400">Search movies, PDFs, books, music &amp; more across torrent indexes — with quality, language and size at a glance.</p>
                </div>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  search(q, cat);
                }}
                className="mx-auto flex max-w-3xl gap-2"
              >
                <input
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search a movie, PDF, book, album…"
                  className="h-12 min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-4 text-base outline-none placeholder:text-zinc-500 focus:border-emerald-400/60"
                />
                <button className="h-12 shrink-0 rounded-xl bg-emerald-500 px-4 font-medium sm:px-6 text-black hover:bg-emerald-400 disabled:opacity-50" disabled={loading}>
                  {loading ? <span className="text-sm">…</span> : <span className="inline-flex items-center gap-2"><Search size={18} /><span className="hidden sm:inline">Search</span></span>}
                </button>
              </form>
              <div className="mx-auto mt-4 flex max-w-3xl flex-wrap justify-center gap-2">
                {CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setCat(c.id);
                      if (q.trim().length >= 2) search(q, c.id);
                    }}
                    className={`rounded-full border px-3 py-1 text-sm ${cat === c.id ? "border-emerald-400/60 bg-emerald-400/10 text-emerald-300" : "border-white/10 text-zinc-400 hover:text-white"}`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </section>

            {searched && (
              <section className="mt-8">
                <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
                  <span className="text-zinc-400">{shown.length} results</span>
                  <button onClick={toggleWatch} className={`rounded-md border px-2 py-1 ${watching ? "border-emerald-400/60 text-emerald-300" : "border-white/10 text-zinc-300 hover:bg-white/5"}`}>
                    <span className="inline-flex items-center gap-1.5"><Star size={14} fill={watching ? "currentColor" : "none"} />{watching ? "Watching" : "Watch this search"}</span>
                  </button>
                  <Select value={quality} onChange={setQuality} label="Any quality" options={qualities} />
                  <Select value={language} onChange={setLanguage} label="Any language" options={languages} />
                  <div className="ml-auto flex items-center gap-2 text-zinc-400">
                    Sort
                    <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="rounded-md border border-white/10 bg-[#12151c] px-2 py-1 text-zinc-200">
                      <option value="seeders">Most seeders</option>
                      <option value="size">Largest</option>
                      <option value="newest">Newest</option>
                    </select>
                  </div>
                </div>
                {errors.length > 0 && <p className="mb-3 text-sm text-amber-400">{errors.join(" · ")} (showing results from other sources)</p>}
                {shown.length === 0 && !loading && <p className="py-16 text-center text-zinc-500">No results. Try different keywords.</p>}
                <ul className="grid grid-cols-[minmax(0,1fr)] gap-3">
                  {shown.map((r) => (
                    <ResultCard key={r.id} r={r} cat={cat} onOpen={() => setSelected(r)} onDownload={() => startDownload(r)} onStream={() => startStream(r)} />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}

        {tab === "watchlist" && (
          <WatchlistView
            watch={watch}
            onChange={saveWatch}
            onOpen={setSelected}
            onDownload={startDownload}
            onStream={startStream}
            onSearch={(w) => {
              setQ(w.q);
              setCat(w.cat);
              search(w.q, w.cat);
            }}
          />
        )}

        {tab === "downloads" && (
          <section className="mt-8">
            <h2 className="mb-4 text-xl font-semibold">Downloads</h2>
            {downloads.length === 0 ? (
              <p className="py-16 text-center text-zinc-500">Nothing downloading yet. Search for something and hit Download.</p>
            ) : (
              <ul className="grid gap-3">
                {downloads.map((d) => (
                  <DownloadCard key={d.infoHash} d={d} onRemove={removeDownload} onPause={togglePause} onPlay={() => setPlaying({ hash: d.infoHash, name: d.name })} />
                ))}
              </ul>
            )}
          </section>
        )}

        <p className="mt-16 text-center text-xs text-zinc-600">
          Only download content you have the right to. You are responsible for complying with copyright law in your country.
        </p>
      </main>

      {playing && (
        <Player
          hash={playing.hash}
          name={playing.name}
          d={downloads.find((x) => x.infoHash === playing.hash)}
          onClose={closePlayer}
          onKeep={() => keepPlaying(playing.hash)}
        />
      )}
      {selected && <Details r={selected} cat={cat} onClose={() => setSelected(null)} onDownload={() => startDownload(selected)} onStream={() => startStream(selected)} />}
    </div>
  );
}

interface WatchItem {
  q: string;
  cat: Category;
  seen: number; // newest "added" timestamp the user has already seen
}

function WatchlistView({
  watch, onChange, onOpen, onDownload, onStream, onSearch,
}: {
  watch: WatchItem[];
  onChange: (w: WatchItem[]) => void;
  onOpen: (r: TorrentResult) => void;
  onDownload: (r: TorrentResult) => void;
  onStream: (r: TorrentResult) => void;
  onSearch: (w: WatchItem) => void;
}) {
  const [data, setData] = useState<Record<string, TorrentResult[]>>({});
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const key = (w: WatchItem) => `${w.cat}:${w.q}`;

  const refresh = useCallback(async () => {
    setBusy(true);
    const entries = await Promise.all(
      watch.map(async (w) => {
        try {
          const r = await fetch(`/api/search?q=${encodeURIComponent(w.q)}&cat=${w.cat}`);
          const j = await r.json();
          const list = ((j.results ?? []) as TorrentResult[]).sort((a, b) => (b.added ?? 0) - (a.added ?? 0));
          return [key(w), list] as const;
        } catch {
          return [key(w), []] as const;
        }
      }),
    );
    setData(Object.fromEntries(entries));
    setCheckedAt(new Date());
    setBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watch.length]);

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const id = setInterval(refresh, 10 * 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [refresh]);

  const markSeen = (w: WatchItem) => {
    const newest = Math.max(w.seen, ...(data[key(w)] ?? []).map((r) => r.added ?? 0));
    onChange(watch.map((x) => (key(x) === key(w) ? { ...x, seen: newest } : x)));
  };

  return (
    <section className="mt-8">
      <div className="mb-4 flex items-center gap-3">
        <h2 className="text-xl font-semibold">Watchlist</h2>
        <button onClick={refresh} disabled={busy} className="rounded-md border border-white/10 px-3 py-1 text-sm hover:bg-white/5 disabled:opacity-50">
          {busy ? "Checking…" : "Check now"}
        </button>
        {checkedAt && <span className="text-xs text-zinc-500">Last checked {checkedAt.toLocaleTimeString()} · auto-checks every 10 min while open</span>}
      </div>
      {watch.length === 0 ? (
        <p className="py-16 text-center text-zinc-500">Nothing watched yet. Search for a title and press “Watch this search” (the star button) to see new uploads here.</p>
      ) : (
        <div className="grid gap-8">
          {watch.map((w) => {
            const list = data[key(w)] ?? [];
            const fresh = list.filter((r) => (r.added ?? 0) > w.seen);
            return (
              <div key={key(w)}>
                <div className="mb-2 flex flex-wrap items-center gap-3">
                  <button onClick={() => onSearch(w)} className="text-lg font-medium hover:text-emerald-300">
                    {w.q}
                  </button>
                  <Chip tone="amber">{w.cat}</Chip>
                  {fresh.length > 0 && <Chip tone="emerald">{fresh.length} new</Chip>}
                  <div className="ml-auto flex gap-3 text-sm">
                    {fresh.length > 0 && (
                      <button onClick={() => markSeen(w)} className="text-sky-400 hover:underline">
                        Mark as seen
                      </button>
                    )}
                    <button onClick={() => onChange(watch.filter((x) => key(x) !== key(w)))} className="text-zinc-500 hover:text-rose-400">
                      Remove
                    </button>
                  </div>
                </div>
                {list.length === 0 ? (
                  <p className="text-sm text-zinc-500">{busy ? "Checking…" : "No results yet."}</p>
                ) : (
                  <ul className="grid grid-cols-[minmax(0,1fr)] gap-3">
                    {list.slice(0, 5).map((r) => (
                      <div key={r.id} className="relative">
                        {(r.added ?? 0) > w.seen && (
                          <span className="absolute -left-1 -top-1 z-10 rounded bg-emerald-500 px-1.5 text-[10px] font-bold text-black">NEW</span>
                        )}
                        <ResultCard r={r} cat={w.cat} onOpen={() => onOpen(r)} onDownload={() => onDownload(r)} onStream={() => onStream(r)} />
                      </div>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

const fmtClock = (t: number) => {
  if (!Number.isFinite(t) || t < 0) t = 0;
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = Math.floor(t % 60);
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
};

// Custom player: grey = full length, whitish = loaded, red = watched (like YouTube).
function VideoSurface({ hash, idx, fileProgress, onError }: { hash: string; idx: number; fileProgress: number; onError: () => void }) {
  const vref = useRef<HTMLVideoElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [info, setInfo] = useState<{ duration: number | null; transcode: boolean } | null>(null);
  const [start, setStart] = useState(0); // offset when a converted stream was restarted mid-way
  const [cur, setCur] = useState(0);
  const [buf, setBuf] = useState<[number, number]>([0, 0]);
  const [vdur, setVdur] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [vol, setVol] = useState(1);
  const [muted, setMuted] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [ui, setUi] = useState(true);
  const [fs, setFs] = useState(false);
  // Safari (iPhone/iPad/Mac) plays HLS natively but not a chunked fragmented-MP4 pipe.
  const [canHls] = useState(() => typeof document !== "undefined" && !!document.createElement("video").canPlayType("application/vnd.apple.mpegurl"));

  useEffect(() => {
    let off = false;
    fetch(`/api/probe/${hash}/${idx}`)
      .then((r) => r.json())
      .then((j) => !off && setInfo(j))
      .catch(() => canHls && !off && onError());
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash, idx]);

  useEffect(() => {
    const v = vref.current;
    if (v) {
      v.volume = vol;
      v.muted = muted;
    }
  }, [vol, muted, start]);

  useEffect(() => {
    const h = () => setFs(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", h);
    return () => document.removeEventListener("fullscreenchange", h);
  }, []);

  const hls = canHls && !!info?.transcode;
  const transcode = !!info?.transcode && !hls;
  const offset = transcode ? start : 0;
  const total = transcode ? (info?.duration ?? offset + Math.max(cur, buf[1])) : vdur || info?.duration || 0;
  const absCur = offset + cur;
  const shownCur = drag !== null ? drag * total : absCur;
  const pct = (n: number) => (total > 0 ? Math.min(100, Math.max(0, (n / total) * 100)) : 0);

  const readBuffered = () => {
    const v = vref.current;
    if (!v) return;
    let r: [number, number] = [0, 0];
    for (let i = 0; i < v.buffered.length; i++) {
      if (v.buffered.start(i) <= v.currentTime + 0.5 && v.buffered.end(i) >= v.currentTime) r = [v.buffered.start(i), v.buffered.end(i)];
    }
    if (r[1] === 0 && v.buffered.length) r = [v.buffered.start(v.buffered.length - 1), v.buffered.end(v.buffered.length - 1)];
    setBuf(r);
  };

  const seek = (t: number) => {
    const v = vref.current;
    if (!v || total <= 0) return;
    t = Math.min(Math.max(0, t), total - 0.5);
    if (!transcode) {
      v.currentTime = t;
    } else if (t >= offset && t <= offset + buf[1] - 0.5) {
      v.currentTime = t - offset; // already loaded in the current converted stream
    } else {
      setStart(t); // restart the converted stream from that point
      setCur(0);
      setBuf([0, 0]);
      setWaiting(true);
    }
  };

  const toggle = () => {
    const v = vref.current;
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };

  const fracAt = (clientX: number) => {
    const r = bar.current?.getBoundingClientRect();
    if (!r) return 0;
    return Math.min(1, Math.max(0, (clientX - r.left) / r.width));
  };

  const poke = () => {
    setUi(true);
    if (idle.current) clearTimeout(idle.current);
    idle.current = setTimeout(() => setUi(false), 3000);
  };

  const fullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else wrap.current?.requestFullscreen?.();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === " " || e.key === "k") {
      e.preventDefault();
      toggle();
    } else if (e.key === "ArrowRight") seek(absCur + 10);
    else if (e.key === "ArrowLeft") seek(absCur - 10);
    else if (e.key === "f") fullscreen();
    else if (e.key === "m") setMuted((m) => !m);
    else return;
    poke();
  };

  const src = hls ? `/api/hls/${hash}/${idx}/index.m3u8` : `/api/stream/${hash}/${idx}${start > 0 ? `?start=${start.toFixed(1)}` : ""}`;
  const hoverT = hover !== null ? hover * total : 0;
  const showUi = ui || !playing || drag !== null;

  return (
    <div
      ref={wrap}
      tabIndex={0}
      onKeyDown={onKey}
      onMouseMove={poke}
      onTouchStart={poke}
      onMouseLeave={() => playing && setUi(false)}
      className={`group relative flex items-center justify-center overflow-hidden bg-black outline-none ${fs ? "h-screen w-screen" : "max-h-full max-w-full rounded-lg"} ${showUi ? "" : "cursor-none"}`}
    >
      {(!canHls || info) && <video
        key={`${idx}-${start}`}
        ref={vref}
        src={src}
        autoPlay
        playsInline
        onClick={toggle}
        onError={onError}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onWaiting={() => setWaiting(true)}
        onPlaying={() => setWaiting(false)}
        onCanPlay={() => setWaiting(false)}
        onTimeUpdate={(e) => {
          setCur(e.currentTarget.currentTime);
          readBuffered();
        }}
        onProgress={readBuffered}
        onDurationChange={(e) => setVdur(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        className={fs ? "h-full w-full object-contain" : "max-h-[calc(100vh-10rem)] max-w-full"}
      />}

      {waiting && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="h-12 w-12 animate-spin rounded-full border-2 border-white/25 border-t-white" />
        </div>
      )}

      <div className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-10 transition-opacity ${showUi ? "opacity-100" : "pointer-events-none opacity-0"}`}>
        {/* seekbar */}
        <div
          ref={bar}
          role="slider"
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(total)}
          aria-valuenow={Math.round(absCur)}
          className="group/bar relative flex h-5 cursor-pointer touch-none items-center"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag(fracAt(e.clientX));
          }}
          onPointerMove={(e) => {
            setHover(fracAt(e.clientX));
            if (drag !== null) setDrag(fracAt(e.clientX));
          }}
          onPointerUp={(e) => {
            if (drag !== null) seek(fracAt(e.clientX) * total);
            setDrag(null);
          }}
          onPointerLeave={() => setHover(null)}
        >
          {hover !== null && total > 0 && (
            <div className="pointer-events-none absolute -top-6 -translate-x-1/2 rounded bg-black/80 px-1.5 py-0.5 text-xs" style={{ left: `${hover * 100}%` }}>
              {fmtClock(hoverT)}
            </div>
          )}
          <div className="relative h-[3px] w-full bg-white/25 transition-all group-hover/bar:h-[5px]">
            {/* downloaded on the server (faint) */}
            <div className="absolute inset-y-0 left-0 bg-white/20" style={{ width: `${Math.min(100, fileProgress * 100)}%` }} />
            {/* loaded in the player (whitish) */}
            <div className="absolute inset-y-0 bg-white/60" style={{ left: `${pct(offset + buf[0])}%`, width: `${pct(buf[1] - buf[0])}%` }} />
            {/* watched (red) */}
            <div className="absolute inset-y-0 left-0 bg-red-500" style={{ width: `${pct(shownCur)}%` }} />
            <div
              className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 scale-0 rounded-full bg-red-500 transition-transform group-hover/bar:scale-100"
              style={{ left: `${pct(shownCur)}%` }}
            />
          </div>
        </div>

        {/* controls */}
        <div className="mt-1 flex items-center gap-3 text-sm">
          <button onClick={toggle} aria-label={playing ? "Pause" : "Play"} className="grid w-6 place-items-center hover:text-white/80">
            {playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}
          </button>
          <button onClick={() => setMuted((m) => !m)} aria-label="Mute" className="grid w-6 place-items-center hover:text-white/80">
            {muted || vol === 0 ? <VolumeX size={20} /> : <Volume2 size={20} />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : vol}
            onChange={(e) => {
              setVol(Number(e.target.value));
              setMuted(false);
            }}
            aria-label="Volume"
            className="hidden h-1 w-20 accent-white sm:block"
          />
          <span className="tabular-nums text-zinc-200">
            {fmtClock(shownCur)} / {total > 0 ? fmtClock(total) : "--:--"}
          </span>
          <button onClick={fullscreen} aria-label="Fullscreen" className="ml-auto hover:text-white/80">
            {fs ? <Minimize size={20} /> : <Maximize size={20} />}
          </button>
        </div>
      </div>
    </div>
  );
}

function Player({ hash, name, d, onClose, onKeep }: { hash: string; name: string; d?: DownloadStatus; onClose: () => void; onKeep: () => void }) {
  const videos = (d?.files ?? []).filter((f) => isVideo(f.name));
  const [picked, setPicked] = useState<number | null>(null);
  const main = videos.length ? videos.reduce((a, b) => (b.length > a.length ? b : a)) : null;
  const idx = picked ?? main?.index ?? null;
  const file = videos.find((f) => f.index === idx);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-black" role="dialog" aria-label="Player">
      <div className="flex items-center gap-3 px-4 py-3">
        <p className="min-w-0 flex-1 truncate text-sm text-zinc-300">{file?.name ?? name}</p>
        {d?.streaming && (
          <button onClick={onKeep} className="rounded-md border border-white/15 px-3 py-1 text-sm hover:bg-white/10">
            Keep &amp; download all
          </button>
        )}
        <button onClick={onClose} className="rounded-md bg-white/10 px-3 py-1 text-sm hover:bg-white/20">
          <X size={14} className="mr-1 inline -mt-0.5" />Close
        </button>
      </div>
      <div className="grid min-h-0 flex-1 place-items-center px-2">
        {idx === null ? (
          <div className="text-center text-zinc-400">
            <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-2 border-white/20 border-t-emerald-400" />
            {d?.error ? <span className="text-rose-400">{d.error}</span> : `Finding peers… ${d?.peers ?? 0} connected`}
          </div>
        ) : (
          <VideoSurface key={idx} hash={hash} idx={idx} fileProgress={file?.progress ?? 0} onError={() => setFailed(true)} />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-xs text-zinc-400">
        {d && (
          <>
            <span>{Math.round(d.progress * 1000) / 10}% buffered/downloaded</span>
            <span>{fmtSpeed(d.downloadSpeed)}</span>
            <span>{d.peers} peers</span>
          </>
        )}
        {videos.length > 1 && (
          <select value={idx ?? ""} onChange={(e) => { setFailed(false); setPicked(Number(e.target.value)); }} className="max-w-full rounded border border-white/10 bg-[#12151c] px-2 py-1 text-zinc-200">
            {videos.map((f) => (
              <option key={f.index} value={f.index}>
                {f.name}
              </option>
            ))}
          </select>
        )}
        {failed && <span className="text-amber-400">Couldn’t play this file in the browser. Use “Keep &amp; download all” and open it in a media player.</span>}
        <span className="ml-auto hidden text-zinc-600 sm:inline">MKV/HEVC are converted live, so seeking may be limited at first.</span>
      </div>
    </div>
  );
}

function Select({ value, onChange, label, options }: { value: string; onChange: (v: string) => void; label: string; options: string[] }) {
  if (options.length === 0) return null;
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className="rounded-md border border-white/10 bg-[#12151c] px-2 py-1 text-zinc-200">
      <option value="">{label}</option>
      {options.map((o) => (
        <option key={o}>{o}</option>
      ))}
    </select>
  );
}

function Poster({ r, cat, className }: { r: TorrentResult; cat: Category; className: string }) {
  const [url, setUrl] = useState<string | null | undefined>(r.poster);
  useEffect(() => {
    if (r.poster) return;
    let off = false;
    fetch(`/api/poster?name=${encodeURIComponent(r.name)}&cat=${cat}`)
      .then((x) => x.json())
      .then((j) => !off && setUrl(j.url ?? null))
      .catch(() => !off && setUrl(null));
    return () => {
      off = true;
    };
  }, [r.poster, r.name, cat]);
  if (!url)
    return (
      <div className={`${className} place-items-center bg-white/5 text-zinc-600`}>
        {r.category.match(/book|comic/i) ? <BookOpen size={28} /> : r.category.match(/music|audio|flac/i) ? <Music size={28} /> : r.category.match(/app|win|mac|unix|game/i) ? <HardDrive size={28} /> : <Clapperboard size={28} />}
      </div>
    );
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" loading="lazy" className={`${className} object-cover`} />;
}

function Chip({ children, tone = "zinc" }: { children: React.ReactNode; tone?: "zinc" | "emerald" | "sky" | "violet" | "amber" }) {
  const tones = {
    zinc: "bg-white/5 text-zinc-300",
    emerald: "bg-emerald-500/15 text-emerald-300",
    sky: "bg-sky-500/15 text-sky-300",
    violet: "bg-violet-500/15 text-violet-300",
    amber: "bg-amber-500/15 text-amber-300",
  };
  return <span className={`rounded-md px-2 py-0.5 text-xs ${tones[tone]}`}>{children}</span>;
}

function Chips({ r }: { r: TorrentResult }) {
  const d = r.details;
  return (
    <div className="flex flex-wrap gap-1.5">
      <Chip tone="amber">{r.category}</Chip>
      {d.quality && <Chip tone="emerald">{d.quality}</Chip>}
      {d.videoSource && <Chip>{d.videoSource}</Chip>}
      {d.codec && <Chip>{d.codec}</Chip>}
      {d.hdr && <Chip tone="violet">{d.hdr}</Chip>}
      {d.audio && <Chip>{d.audio}</Chip>}
      {d.season && <Chip>{d.season}</Chip>}
      {d.languages.map((l) => (
        <Chip key={l} tone="sky">{l}</Chip>
      ))}
      {d.formats.map((f) => (
        <Chip key={f} tone="violet">{f}</Chip>
      ))}
    </div>
  );
}

function Health({ s, l }: { s: number; l: number }) {
  const color = s >= 20 ? "text-emerald-400" : s >= 3 ? "text-amber-400" : "text-rose-400";
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-sm">
      <span className={`inline-flex items-center ${color}`}><ArrowUp size={14} />{s}</span> <span className="inline-flex items-center text-zinc-500"><ArrowDown size={14} />{l}</span>
    </span>
  );
}

function ResultCard({ r, cat, onOpen, onDownload, onStream }: { r: TorrentResult; cat: Category; onOpen: () => void; onDownload: () => void; onStream: () => void }) {
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-xl border border-white/5 bg-white/[0.03] p-3 hover:border-white/15 sm:flex-row sm:gap-4">
      <Poster r={r} cat={cat} className="hidden h-28 w-20 shrink-0 rounded-md sm:grid" />
      <div className="min-w-0 flex-1">
        <button onClick={onOpen} className="block max-w-full break-words text-left font-medium hover:text-emerald-300 sm:truncate">
          {r.name}
        </button>
        {(r.rating || r.genres) && (
          <p className="mt-0.5 text-xs text-zinc-400">
            {r.rating ? <><Star size={12} className="mb-0.5 inline" fill="currentColor" /> {r.rating}</> : ""} {r.runtime ? `· ${r.runtime} min` : ""} {r.genres ? `· ${r.genres.join(", ")}` : ""}
          </p>
        )}
        <div className="mt-2">
          <Chips r={r} />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-zinc-400">
          <span>{formatBytes(r.size)}</span>
          <Health s={r.seeders} l={r.leechers} />
          <span>{fmtDate(r.added)}</span>
          <span className="text-zinc-600">{r.source}</span>
        </div>
      </div>
      <div className="flex shrink-0 flex-row gap-2 sm:flex-col sm:justify-center">
        {canStream(r) && (
          <button onClick={onStream} className="rounded-lg bg-sky-500 px-4 py-2 text-sm font-medium text-black hover:bg-sky-400">
            <span className="inline-flex items-center gap-1.5"><Play size={14} fill="currentColor" />Stream</span>
          </button>
        )}
        <button onClick={onDownload} className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-medium text-black hover:bg-emerald-400">
          <span className="inline-flex items-center gap-1.5"><Download size={14} />Download</span>
        </button>
        <button onClick={onOpen} className="rounded-lg border border-white/10 px-4 py-1.5 text-sm text-zinc-300 hover:bg-white/5">
          Details
        </button>
      </div>
    </li>
  );
}

function Details({ r, cat, onClose, onDownload, onStream }: { r: TorrentResult; cat: Category; onClose: () => void; onDownload: () => void; onStream: () => void }) {
  const [copied, setCopied] = useState(false);
  const magnet = magnetFor(r.infoHash, r.name);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  const rows: [string, string][] = [
    ["Size", formatBytes(r.size)],
    ["Seeders / Leechers", `${r.seeders} / ${r.leechers}`],
    ["Files", r.files ? String(r.files) : "—"],
    ["Added", fmtDate(r.added)],
    ["Source", r.source],
    ["Category", r.category],
    ["Quality", r.details.quality ?? "—"],
    ["Video source", r.details.videoSource ?? "—"],
    ["Codec", r.details.codec ?? "—"],
    ["Audio", r.details.audio ?? "—"],
    ["Language", r.details.languages.join(", ") || "Not specified"],
    ["Year", String(r.year ?? r.details.year ?? "—")],
  ];
  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-black/70 p-4" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-2xl overflow-auto rounded-2xl border border-white/10 bg-[#12151c] p-6" onClick={(e) => e.stopPropagation()}>
        <div className="flex gap-4">
          <Poster r={r} cat={cat} className="grid h-40 w-28 shrink-0 rounded-lg" />
          <div className="min-w-0">
            <h3 className="break-words text-lg font-semibold">{r.name}</h3>
            {(r.rating || r.genres) && (
              <p className="mt-1 text-sm text-zinc-400">
                {r.rating ? <><Star size={12} className="mb-0.5 inline" fill="currentColor" /> {r.rating}/10</> : ""} {r.runtime ? `· ${r.runtime} min` : ""} {r.genres ? `· ${r.genres.join(", ")}` : ""}
              </p>
            )}
            <div className="mt-3">
              <Chips r={r} />
            </div>
            {r.imdb && r.imdb.startsWith("tt") && (
              <a href={`https://www.imdb.com/title/${r.imdb}`} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm text-sky-400 hover:underline">
                <span className="inline-flex items-center gap-1">View on IMDb<ExternalLink size={13} /></span>
              </a>
            )}
          </div>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between border-b border-white/5 py-1">
              <dt className="text-zinc-500">{k}</dt>
              <dd className="text-right">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 break-all font-mono text-xs text-zinc-600">{r.infoHash}</p>
        <div className="mt-5 flex flex-wrap gap-2">
          {canStream(r) && (
            <button onClick={onStream} className="rounded-lg bg-sky-500 px-5 py-2 font-medium text-black hover:bg-sky-400">
              <span className="inline-flex items-center gap-2"><Play size={16} fill="currentColor" />Stream now</span>
            </button>
          )}
          <button onClick={onDownload} className="rounded-lg bg-emerald-500 px-5 py-2 font-medium text-black hover:bg-emerald-400">
            <span className="inline-flex items-center gap-2"><Download size={16} />Download now</span>
          </button>
          <a href={magnet} className="rounded-lg border border-white/10 px-4 py-2 text-sm hover:bg-white/5">
            <span className="inline-flex items-center gap-1.5"><Magnet size={14} />Open magnet</span>
          </a>
          <button
            onClick={async () => {
              await navigator.clipboard.writeText(magnet);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="rounded-lg border border-white/10 px-4 py-2 text-sm hover:bg-white/5"
          >
            <span className="inline-flex items-center gap-1.5">{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "Copied!" : "Copy magnet"}</span>
          </button>
          <button onClick={onClose} className="ml-auto rounded-lg px-4 py-2 text-sm text-zinc-400 hover:text-white">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function DownloadCard({ d, onRemove, onPause, onPlay }: { d: DownloadStatus; onRemove: (hash: string, del: boolean) => void; onPause: (hash: string, paused: boolean) => void; onPlay: () => void }) {
  const pct = Math.round(d.progress * 1000) / 10;
  const [open, setOpen] = useState(false);
  return (
    <li className="min-w-0 rounded-xl border border-white/5 bg-white/[0.03] p-3 sm:p-4">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-full flex-1 sm:min-w-0">
          <p className="break-words font-medium sm:truncate">
            {d.streaming && <span className="mr-2 rounded bg-sky-500/20 px-1.5 text-xs text-sky-300">STREAMING</span>}
            {d.name}
          </p>
          {d.error ? (
            <p className="mt-1 text-sm text-rose-400">{d.error}</p>
          ) : (
            <p className="mt-1 text-sm text-zinc-400">
              {d.paused
                ? `Paused · ${formatBytes(d.downloaded)} of ${formatBytes(d.length)}`
                : !d.ready
                ? `Finding peers… (${d.peers} connected)`
                : d.done
                  ? `Complete · ${formatBytes(d.length)}`
                  : `${formatBytes(d.downloaded)} of ${formatBytes(d.length)} · ${fmtSpeed(d.downloadSpeed)} · ${d.peers} peers · ETA ${fmtEta(d.timeRemaining)}`}
            </p>
          )}
        </div>
        {!d.done && (
          <button onClick={() => onPause(d.infoHash, d.paused)} className="rounded-md border border-white/10 px-2.5 py-0.5 text-sm text-zinc-200 hover:bg-white/5">
            <span className="inline-flex items-center gap-1">{d.paused ? <Play size={13} fill="currentColor" /> : <Pause size={13} fill="currentColor" />}{d.paused ? "Resume" : "Pause"}</span>
          </button>
        )}
        <button onClick={() => onRemove(d.infoHash, false)} className="text-sm text-zinc-400 hover:text-white">
          {d.done ? "Remove" : "Cancel"}
        </button>
        <button
          onClick={() => confirm("Remove and delete downloaded files from disk?") && onRemove(d.infoHash, true)}
          className="text-sm text-rose-400/80 hover:text-rose-300"
        >
          <span className="inline-flex items-center gap-1"><Trash2 size={13} />Delete files</span>
        </button>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
        <div className={`h-full rounded-full transition-all ${d.done ? "bg-emerald-500" : d.paused ? "bg-zinc-500" : "bg-gradient-to-r from-emerald-400 to-cyan-400"}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-2 flex items-center justify-between text-xs text-zinc-500">
        <span>{pct}%</span>
        <span className="min-w-0 truncate pl-4">Saved to {d.path}</span>
      </div>
      {d.files.length > 0 && (
        <>
          <button onClick={() => setOpen(!open)} className="mt-2 text-sm text-sky-400 hover:underline">
            {open ? "Hide" : "Show"} files ({d.files.length})
          </button>
          {open && (
            <ul className="mt-2 divide-y divide-white/5 text-sm">
              {d.files.map((f) => (
                <li key={f.index} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5">
                  <span className="min-w-full flex-1 break-words sm:min-w-0 sm:truncate">{f.name}</span>
                  <span className="text-zinc-500">{formatBytes(f.length)}</span>
                  <span className="w-12 text-right text-zinc-500">{Math.round(f.progress * 100)}%</span>
                  {isVideo(f.name) && (
                    <button onClick={onPlay} className="text-emerald-400 hover:underline">
                      Play
                    </button>
                  )}
                  <a href={`/api/files/${d.infoHash}/${f.index}?download=1`} className="text-sky-400 hover:underline">
                    Save
                  </a>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </li>
  );
}
