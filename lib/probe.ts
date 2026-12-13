import { spawn } from "node:child_process";

const cache = new Map<string, Promise<number | null>>();

/** Duration (seconds) of a torrent file, read with ffprobe over our own Range endpoint. Cached per file. */
export function probeDuration(origin: string, hash: string, index: string): Promise<number | null> {
  const key = `${hash}/${index}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const p = new Promise<number | null>((resolve) => {
    const ff = spawn(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", `${origin}/api/files/${hash}/${index}`],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    const timer = setTimeout(() => ff.kill("SIGKILL"), 40_000);
    let out = "";
    ff.stdout.on("data", (c) => (out += c));
    ff.on("error", () => resolve(null));
    ff.on("close", () => {
      clearTimeout(timer);
      const d = parseFloat(out);
      resolve(Number.isFinite(d) && d > 0 ? d : null);
    });
  }).then((d) => {
    if (d === null) cache.delete(key); // allow a retry later
    return d;
  });
  cache.set(key, p);
  return p;
}

/** Base URL for talking to this same server from a child process (works behind tunnels/proxies). */
export function localOrigin(port: string) {
  return `http://127.0.0.1:${port || process.env.PORT || 3000}`;
}
