/** Decide whether a file can be played by the browser as-is or must be converted by ffmpeg. */
export function playbackMode(torrentName: string, fileName: string) {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  const hevc = /x265|hevc|h\.?265|av1|10.?bit/i.test(`${torrentName} ${fileName}`);
  const native = ["mp4", "m4v", "webm"].includes(ext) && !hevc;
  const copyVideo = !hevc && /264|avc/i.test(`${torrentName} ${fileName}`);
  return { native, hevc, copyVideo };
}
