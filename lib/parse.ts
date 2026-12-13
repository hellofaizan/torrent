import type { TorrentDetails } from "./types";

const LANGS: Record<string, RegExp> = {
  English: /\b(english|eng)\b/i,
  Hindi: /\b(hindi|hin)\b/i,
  Tamil: /\b(tamil|tam)\b/i,
  Telugu: /\b(telugu|tel)\b/i,
  Malayalam: /\b(malayalam|mal)\b/i,
  Kannada: /\b(kannada|kan)\b/i,
  Bengali: /\b(bengali|ben)\b/i,
  Punjabi: /\b(punjabi)\b/i,
  Spanish: /\b(spanish|espa[nñ]ol|castellano|latino|spa)\b/i,
  French: /\b(french|fran[cç]ais|vff|vfq|truefrench|fre)\b/i,
  German: /\b(german|deutsch|ger)\b/i,
  Italian: /\b(italian|ita)\b/i,
  Portuguese: /\b(portuguese|portugu[eê]s|por|dublado)\b/i,
  Russian: /\b(russian|rus)\b/i,
  Japanese: /\b(japanese|jpn)\b/i,
  Korean: /\b(korean|kor)\b/i,
  Chinese: /\b(chinese|mandarin|cantonese|chi|chs|cht)\b/i,
  Arabic: /\b(arabic|ara)\b/i,
  Turkish: /\b(turkish|tur)\b/i,
  Dutch: /\b(dutch|nl)\b/i,
  Polish: /\b(polish|pol|lektor)\b/i,
};

const FORMATS = [
  "pdf", "epub", "mobi", "azw3", "djvu", "cbz", "cbr", "docx",
  "mkv", "mp4", "avi", "mp3", "flac", "m4b", "iso", "zip", "exe", "dmg",
];

export function parseDetails(name: string, isBookish = false): TorrentDetails {
  const n = name.replace(/[._]/g, " ");
  const d: TorrentDetails = { languages: [], formats: [] };

  if (/\b(2160p|4k|uhd)\b/i.test(n)) d.quality = "4K";
  else if (/\b1080p\b/i.test(n)) d.quality = "1080p";
  else if (/\b720p\b/i.test(n)) d.quality = "720p";
  else if (/\b(480p|576p)\b/i.test(n)) d.quality = "480p";
  else if (/\b(cam|camrip|hdcam|ts|telesync|hdts)\b/i.test(n)) d.quality = "CAM";

  if (/\b(blu-?ray|bdrip|brrip|bd25|bd50)\b/i.test(n)) d.videoSource = "BluRay";
  else if (/\bweb-?dl\b/i.test(n)) d.videoSource = "WEB-DL";
  else if (/\bweb-?rip\b/i.test(n)) d.videoSource = "WEBRip";
  else if (/\bhdtv\b/i.test(n)) d.videoSource = "HDTV";
  else if (/\bdvdrip|dvd\b/i.test(n)) d.videoSource = "DVD";
  else if (/\bremux\b/i.test(n)) d.videoSource = "Remux";

  if (/\b(x265|h\.?265|hevc)\b/i.test(n)) d.codec = "HEVC";
  else if (/\b(x264|h\.?264|avc)\b/i.test(n)) d.codec = "H.264";
  else if (/\bav1\b/i.test(n)) d.codec = "AV1";

  const aud = n.match(/\b(DDP?\s?[57]\.1|DD\+?|AAC|AC3|DTS(?:-HD)?|TrueHD|Atmos|FLAC|MP3|EAC3)\b/i);
  if (aud) d.audio = aud[1].toUpperCase();

  if (/\bdolby ?vision|\bDV\b/i.test(n)) d.hdr = "Dolby Vision";
  else if (/\bhdr10\+?|\bhdr\b/i.test(n)) d.hdr = "HDR";

  const year = n.match(/\b(19[2-9]\d|20[0-4]\d)\b/);
  if (year) d.year = Number(year[1]);

  const ep = n.match(/\bS(\d{1,2})(?:E(\d{1,3}))?\b/i);
  if (ep) d.season = ep[2] ? `S${ep[1].padStart(2, "0")}E${ep[2].padStart(2, "0")}` : `Season ${Number(ep[1])}`;

  for (const [lang, re] of Object.entries(LANGS)) {
    // ambiguous 3-letter codes only trusted when name has no other signal; keep it simple:
    if (re.test(n)) d.languages.push(lang);
  }
  // code lists like EN/ITA/FR/ES/DE or ENG+HIN
  const CODES: Record<string, string> = {
    EN: "English", ENG: "English", HI: "Hindi", HIN: "Hindi", FR: "French", FRE: "French",
    ES: "Spanish", SPA: "Spanish", DE: "German", GER: "German", IT: "Italian", ITA: "Italian",
    PT: "Portuguese", RU: "Russian", RUS: "Russian", JA: "Japanese", JPN: "Japanese",
    KO: "Korean", KOR: "Korean", ZH: "Chinese", CHI: "Chinese", TA: "Tamil", TE: "Telugu",
  };
  for (const list of name.match(/\b[A-Z]{2,3}(?:[\/+,][A-Z]{2,3})+\b/g) ?? []) {
    for (const c of list.split(/[\/+,]/)) {
      const l = CODES[c];
      if (l && !d.languages.includes(l)) d.languages.push(l);
    }
  }
  if (/\b(multi|dual[ -]?audio)\b/i.test(n) && d.languages.length < 2) d.languages.push("Multi-audio");
  // Drop noisy false-positives: a lone "Tamil"/"Hindi" etc. is fine; but drop code-ish hits when many matched
  if (d.languages.length > 6) d.languages = d.languages.slice(0, 6);

  const lower = n.toLowerCase();
  for (const f of FORMATS) {
    if (new RegExp(`\\b${f}\\b`).test(lower)) d.formats.push(f.toUpperCase());
  }
  if (isBookish && d.formats.length === 0) d.formats = [];

  return d;
}

export function formatBytes(n: number): string {
  if (!n) return "—";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toFixed(n >= 100 || i === 0 ? 0 : 1)} ${u[i]}`;
}
