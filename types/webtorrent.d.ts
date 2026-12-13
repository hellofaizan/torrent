declare module "webtorrent" {
  interface WTFile {
    name: string;
    path: string;
    length: number;
    type: string;
    progress: number;
    select(): void;
    deselect(): void;
    stream(opts?: { start?: number; end?: number }): ReadableStream;
  }
  interface WTTorrent {
    infoHash: string;
    name: string;
    path: string;
    progress: number;
    downloadSpeed: number;
    uploadSpeed: number;
    numPeers: number;
    destroyed?: boolean;
    paused: boolean;
    wires: { destroy(): void }[];
    pieces: unknown[];
    deselect(start: number, end: number, priority?: number): void;
    pause(): void;
    resume(): void;
    downloaded: number;
    length: number;
    timeRemaining: number;
    done: boolean;
    ready: boolean;
    files: WTFile[];
    on(event: string, cb: (...args: never[]) => void): void;
  }
  export default class WebTorrent {
    constructor(opts?: Record<string, unknown>);
    torrents: WTTorrent[];
    add(id: string, opts?: { path?: string }): WTTorrent;
    get(id: string): Promise<WTTorrent | null>;
    remove(t: WTTorrent | string, opts?: { destroyStore?: boolean }): Promise<void>;
    on(event: string, cb: (...args: never[]) => void): void;
  }
}
