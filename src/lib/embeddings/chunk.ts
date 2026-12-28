/** Target chunk size in characters (roughly 400 tokens of English). */
export const CHUNK_SIZE = 1500;
export const CHUNK_OVERLAP = 200;
/** Upper bound per document, so one huge file cannot stall a sync. */
export const MAX_CHUNKS = 400;

/** Clean text for storage: Postgres rejects NUL, and extra space wastes tokens. */
export function cleanText(text: string): string {
  return text
    .replace(/\u0000/g, "")
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Split text into overlapping chunks, preferring paragraph, then line, then
 * sentence, then word boundaries in the last half of each window.
 */
export function chunkText(
  text: string,
  size = CHUNK_SIZE,
  overlap = CHUNK_OVERLAP,
): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + size, text.length);
    if (end < text.length) {
      const window = text.slice(start, end);
      for (const sep of ["\n\n", "\n", ". ", " "]) {
        const at = window.lastIndexOf(sep);
        if (at >= size / 2) {
          end = start + at + sep.length;
          break;
        }
      }
    }
    const chunk = text.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= text.length) break;
    start = end - overlap;
  }
  return chunks;
}
