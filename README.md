# TorrentFinder

A self-hosted web app to **search torrents, stream them in the browser, or download them** — all from one page. Built with Next.js and WebTorrent; the torrent engine runs server-side, so your browser never needs a torrent client.

## Features

- **Search** movies, TV, music, software, books/PDFs and more across ApiBay and YTS (mirrors raced in parallel for speed). Results are de-duplicated and sorted by seeders.
- **Rich details** parsed from the release name: quality, source, codec, audio, HDR, year, season, languages, file format, size and seeders.
- **Posters** fetched automatically (YTS, then iTunes artwork fallback).
- **Filters & sorting** by quality, language, seeders, size.
- **Fast downloads**: live tracker list, DHT/LSD/uTP, up to 500 connections, periodic re-announce when the swarm is small.
- **Pause / resume**, cancel, and delete files, per download.
- **In-browser streaming** — no need to download first:
  - MP4/WebM play directly using HTTP Range requests.
  - MKV / HEVC / other formats are converted on the fly with ffmpeg to fragmented MP4.
  - **Seeking loads only the sought region** — the torrent fetches pieces from that position, for both native and converted streams.
  - Custom player with a YouTube-style seekbar: grey = full length, light = downloaded/buffered, red = watched. Keyboard shortcuts (Space/K, ←/→, F, M), volume, fullscreen.
  - Streamed torrents are removed when you close the player, unless you choose **Keep & download all**.
- **Watchlist** (stored in your browser): track titles and check what's new — no auto-downloading.
- Lucide icons throughout.

## Requirements

- Node.js 20+
- **ffmpeg and ffprobe** on your `PATH` (only needed for streaming MKV/HEVC and for duration probing)
- A machine that can reach BitTorrent peers (open outbound ports; a VPN is recommended)

## Getting started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Production:

```bash
npm run build
npm start
```

## Configuration

| Variable       | Default       | Description                          |
| -------------- | ------------- | ------------------------------------ |
| `DOWNLOAD_DIR` | `./downloads` | Where downloaded files are stored    |

## How it works

```
Browser ──> /api/search            ApiBay + YTS → normalized results
        ──> /api/downloads         add / list / pause / resume / keep / delete
        ──> /api/files/:hash/:idx  Range-capable file stream (play or save)
        ──> /api/stream/:hash/:idx native → redirect to /files; else ffmpeg → fMP4
        ──> /api/probe/:hash/:idx  ffprobe duration for an accurate seekbar
        ──> /api/poster            poster lookup with cache
```

- `lib/engine.ts` — WebTorrent singleton (kept on `globalThis` so it survives hot reloads).
- `lib/sources.ts` — search providers with retry/timeout.
- `lib/parse.ts` — release-name parser.
- `lib/stream.ts` — decides native playback vs. conversion.
- `components/app.tsx` — the whole UI (search, watchlist, downloads, player).

## Project structure

```
app/            Next.js app router pages and API routes
components/     UI (app.tsx)
lib/            engine, sources, parser, trackers, stream helpers
types/          loose WebTorrent typings
downloads/      default download directory (git-ignored)
```

## Notes & limitations

- The torrent engine runs in the Next.js server process, so this is meant for **self-hosting / local use**, not serverless platforms.
- Speed depends on swarm size and your ISP; low-seeder torrents will be slow.
- Seeking to a part nobody in the swarm has will buffer until a peer supplies it.
- Adult-category results are filtered out.

## Legal

Use this software only for content you have the right to download and share (public-domain, Creative Commons, your own files, etc.). You are responsible for complying with the copyright laws of your jurisdiction. The authors do not host or endorse any content.
