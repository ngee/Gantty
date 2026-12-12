/** Which system the page runs on, from the browser's user agent. Used to pick the matching look. */
export function platformOf(ua: string): "mac" | "win" | "other" {
  if (/Windows/i.test(ua)) return "win";
  if (/Macintosh|Mac OS X/i.test(ua)) return "mac";
  return "other";
}
