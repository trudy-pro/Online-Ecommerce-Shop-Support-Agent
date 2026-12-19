import { CHUNK } from "@/config/assistant";

/**
 * Splits document text into chunks of at most CHUNK.maxChars characters,
 * overlap included. Splits on paragraphs, then lines, then sentences, then
 * single characters as a last resort, never inside an emoji or other
 * two-part character. Each chunk starts with up to CHUNK.overlap characters
 * from the end of the previous one, so a sentence cut at a boundary is still
 * found.
 */

const sentenceSegmenter = new Intl.Segmenter("en", { granularity: "sentence" });

/** Cleans line endings and outer whitespace. */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Splits after each separator, keeping it, so joining the pieces gives the text back. */
function splitKeeping(text: string, separator: string): string[] {
  const pieces: string[] = [];
  let start = 0;
  for (let i = text.indexOf(separator); i !== -1; i = text.indexOf(separator, start)) {
    pieces.push(text.slice(start, i + separator.length));
    start = i + separator.length;
  }
  if (start < text.length) pieces.push(text.slice(start));
  return pieces;
}

function splitSentences(text: string): string[] {
  return Array.from(sentenceSegmenter.segment(text), (s) => s.segment);
}

/** Last resort: whole characters (code points), so emoji stay whole. */
function splitCharacters(text: string, max: number): string[] {
  const out: string[] = [];
  let current = "";
  for (const ch of text) {
    if (current.length + ch.length > max) {
      out.push(current);
      current = "";
    }
    current += ch;
  }
  if (current) out.push(current);
  return out;
}

const LEVELS: ((text: string) => string[])[] = [
  (t) => splitKeeping(t, "\n\n"),
  (t) => splitKeeping(t, "\n"),
  splitSentences,
];

/** Pieces no longer than `max`, splitting only as finely as needed. */
function pieces(text: string, max: number, level = 0): string[] {
  if (text.length <= max) return [text];
  if (level >= LEVELS.length) return splitCharacters(text, max);
  const parts = LEVELS[level](text);
  if (parts.length <= 1) return pieces(text, max, level + 1);
  return parts.flatMap((p) => pieces(p, max, level + 1));
}

/** Joins neighbouring pieces while they fit. */
function merge(parts: string[], max: number): string[] {
  const bodies: string[] = [];
  let current = "";
  for (const part of parts) {
    if (current && current.length + part.length > max) {
      bodies.push(current);
      current = "";
    }
    current += part;
  }
  if (current) bodies.push(current);
  return bodies;
}

/** The end of the previous chunk, starting at a word boundary when one is near. */
function overlapTail(previous: string, size: number): string {
  if (size <= 0 || previous.length === 0) return "";
  let start = Math.max(0, previous.length - size);
  // Never start on the second half of a two-part character.
  const code = previous.charCodeAt(start);
  if (code >= 0xdc00 && code <= 0xdfff) start++;
  const tail = previous.slice(start);
  const space = tail.search(/\s/);
  return space > 0 && space < tail.length - 1 ? tail.slice(space + 1) : tail;
}

export type ChunkResult = {
  /** What gets embedded and stored. */
  chunks: string[];
  /** The chunks without overlap; joined, they are exactly the normalized text. */
  bodies: string[];
};

export function chunkWithBodies(text: string, opts = CHUNK): ChunkResult {
  const clean = normalizeText(text);
  if (!clean) return { chunks: [], bodies: [] };
  const bodyMax = opts.maxChars - opts.overlap;
  const bodies = merge(pieces(clean, bodyMax), bodyMax);
  const chunks = bodies
    .map((body, i) => (i === 0 ? body : overlapTail(bodies[i - 1], opts.overlap) + body).trim())
    .filter((c) => c.length > 0);
  return { chunks, bodies };
}

export function chunkText(text: string, opts = CHUNK): string[] {
  return chunkWithBodies(text, opts).chunks;
}
