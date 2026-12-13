export type Category = "all" | "movies" | "tv" | "books" | "audio" | "apps" | "games";

export interface TorrentResult {
  id: string;
  name: string;
  infoHash: string;
  size: number;
  seeders: number;
  leechers: number;
  files: number | null;
  added: number | null; // unix seconds
  source: string;
  category: string;
  details: TorrentDetails;
  // movie metadata (YTS)
  poster?: string;
  year?: number;
  rating?: number;
  runtime?: number;
  genres?: string[];
  imdb?: string;
}

export interface TorrentDetails {
  quality?: string; // 1080p, 4K...
  videoSource?: string; // BluRay, WEB-DL...
  codec?: string; // x265, x264, AV1
  audio?: string; // AAC, DDP5.1...
  languages: string[];
  formats: string[]; // pdf, epub, mkv...
  year?: number;
  hdr?: string;
  season?: string; // S01E02
}

export interface DownloadFile {
  index: number;
  name: string;
  length: number;
  progress: number;
}

export interface DownloadStatus {
  infoHash: string;
  name: string;
  progress: number;
  downloadSpeed: number;
  uploadSpeed: number;
  peers: number;
  downloaded: number;
  length: number;
  timeRemaining: number;
  done: boolean;
  ready: boolean;
  paused: boolean;
  streaming: boolean;
  error?: string;
  path: string;
  files: DownloadFile[];
}
