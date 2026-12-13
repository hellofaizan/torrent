export const TRACKERS = [
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://open.stealth.si:80/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://tracker.dler.org:6969/announce",
  "udp://open.demonii.com:1337/announce",
  "udp://exodus.desync.com:6969/announce",
  "udp://explodie.org:6969/announce",
  "udp://tracker.tiny-vps.com:6969/announce",
  "udp://tracker.moeking.me:6969/announce",
  "udp://opentracker.i2p.rocks:6969/announce",
  "udp://tracker.openbittorrent.com:6969/announce",
  "udp://tracker.cyberia.is:6969/announce",
  "udp://p4p.arenabay.com:1337/announce",
  "udp://tracker.theoks.net:6969/announce",
  "udp://retracker.lanta-net.ru:2710/announce",
  "https://tracker.tamersunion.org:443/announce",
];

let live: string[] = [];
let liveAt = 0;

// Fetch a community-maintained list of fast, healthy trackers (cached 6h).
export async function refreshTrackers(): Promise<void> {
  if (Date.now() - liveAt < 6 * 3600_000) return;
  liveAt = Date.now();
  try {
    const res = await fetch(
      "https://cdn.jsdelivr.net/gh/ngosang/trackerslist@master/trackers_best.txt",
      { signal: AbortSignal.timeout(6000), cache: "no-store" },
    );
    live = (await res.text()).split(/\s+/).filter((t) => /^(udp|https?|wss?):\/\//.test(t));
  } catch {
    liveAt = 0;
  }
}

export function magnetFor(infoHash: string, name: string): string {
  const all = [...new Set([...TRACKERS, ...live])];
  const tr = all.map((t) => `&tr=${encodeURIComponent(t)}`).join("");
  return `magnet:?xt=urn:btih:${infoHash}&dn=${encodeURIComponent(name)}${tr}`;
}
