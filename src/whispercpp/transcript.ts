/** Scripts written without spaces between sentences. */
const UNSPACED = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u

/**
 * Joins the segments of a whisper-server response into one line.
 *
 * The server ends every segment with a newline, and a segment is not a
 * sentence: v1.9.2 cuts them every 60 characters, even inside a word. A segment
 * that starts a new word begins with a space, so the newline is dropped instead
 * of being replaced with one.
 */
export function joinSegments(text: string): string {
  let joined = ""

  for (const segment of text.split(/[\r\n]+/)) {
    // The first segment of a 30 s window can come without its leading space.
    const glued = /[.,!?;:…]$/.test(joined) && /^\p{L}/u.test(segment) && !UNSPACED.test(segment)
    joined += glued ? ` ${segment}` : segment
  }

  return joined.replace(/\s+/g, " ").trim()
}
