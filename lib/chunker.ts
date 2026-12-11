// =============================================================================
// lib/chunker.ts - file reading and chunking.
//
// Formats, encoding fallbacks and the stable-id scheme are inherited from the
// original Python converter, ported to Node:
//   - same formats: .txt .md .json .jsonl .docx .pdf
//   - same encoding fallback: UTF-8 -> cp1251 -> best effort
//   - same JSON trick: parse and pull out all string values, otherwise read the
//     file as plain text
//   - same stable id scheme: sha256("path|index|preview")
//   - the same window as before, but now in TOKENS: size/overlap are token
//     counts (estimated from the text language), not characters.
//     RU: a word is about 2-4 tokens - EN: a word is about 1-2 tokens.
//
// Improvements:
//   1. .md is split by headings first, and the window applies to large
//      sections, so chunks follow meaning rather than a character counter.
//   2. .jsonl is parsed line by line (each line is a separate JSON object).
//   3. .docx is read with mammoth, which also extracts tables.
//   4. .pdf is read with unpdf (pdf.js without native bindings) - all pages.
//      NOTE: image-only scans without a text layer come out empty (no OCR).
// =============================================================================

import crypto from "crypto";
import { promises as fs } from "fs";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { Chunk } from "./types";

/** Default extension set: text, markdown, json, jsonl, docx and pdf. */
export const DEFAULT_EXTENSIONS = [".txt", ".md", ".json", ".jsonl", ".docx", ".pdf"];

/** Maximum readable file size (10 MB) - a guard against binary junk. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/**
 * Read text, detecting the encoding.
 * Order: BOM (UTF-8/UTF-16) -> UTF-16 heuristic without BOM -> strict UTF-8 ->
 * windows-1251 -> read with replacement of broken characters.
 *
 * Node subtlety: Buffer.toString("utf-8") NEVER throws - it silently inserts
 * U+FFFD. That is why a strict TextDecoder(fatal) check comes first. Another
 * subtlety: UTF-16 text is often "valid" UTF-8 (NUL bytes are legal), so
 * NUL-based detection runs BEFORE UTF-8.
 */
async function readTextBuffer(raw: Buffer): Promise<string> {
  // 1. BOM - the most reliable marker.
  if (raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf) {
    return raw.subarray(3).toString("utf-8");
  }
  if (raw.length >= 2 && raw[0] === 0xff && raw[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(raw.subarray(2));
  }
  if (raw.length >= 2 && raw[0] === 0xfe && raw[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(raw.subarray(2));
  }

  // 2. Without BOM: UTF-16 heuristic on the byte halves.
  //    For UTF-16LE the odd bytes are almost always < 0x20 (0x00 for ASCII,
  //    0x04 for Cyrillic); for UTF-16BE the even ones. Plain 8-bit text has no
  //    such skew.
  const sample = raw.subarray(0, Math.min(raw.length, 4096));
  const halfLooksLikeHighByte = (offset: number): boolean => {
    let small = 0;
    let total = 0;
    for (let i = offset; i < sample.length; i += 2) {
      total++;
      if (sample[i] < 0x20) small++;
    }
    return total >= 8 && small / total > 0.9;
  };
  if (halfLooksLikeHighByte(1)) return new TextDecoder("utf-16le").decode(raw);
  if (halfLooksLikeHighByte(0)) return new TextDecoder("utf-16be").decode(raw);

  // 3. Strict UTF-8, then cp1251, then as-is with replacement.
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    try {
      return new TextDecoder("windows-1251").decode(raw);
    } catch {
      return raw.toString("utf-8");
    }
  }
}

/** Collect all string values from an arbitrary JSON tree. */
function walkJson(value: unknown, lines: string[]): void {
  if (typeof value === "string") {
    lines.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) walkJson(item, lines);
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) walkJson(item, lines);
  } else if (value !== null && value !== undefined) {
    lines.push(String(value));
  }
}

/** Read .json/.jsonl: text from string values, or the raw file when parsing fails. */
async function readJsonLike(raw: Buffer, jsonl: boolean): Promise<string> {
  const text = (await readTextBuffer(raw)).replace(/^\uFEFF/, ""); // drop the BOM
  const lines: string[] = [];
  const tryParse = (chunk: string): boolean => {
    try {
      walkJson(JSON.parse(chunk), lines);
      return true;
    } catch {
      return false;
    }
  };
  if (jsonl) {
    // JSONL: each line is standalone JSON. A broken line is skipped instead of
    // failing the whole file (notes often contain service lines).
    let ok = false;
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      if (tryParse(line)) ok = true;
    }
    if (ok) return lines.join("\n");
  } else if (tryParse(text)) {
    return lines.join("\n");
  }
  return text;
}

/** Read .docx with mammoth: text plus table contents. */
async function readDocx(raw: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer: raw });
  return result.value;
}

/**
 * Read .pdf: pdf.js extracts the text layer of every page.
 * mergePages: true -> one combined text (the window splits it afterwards).
 * Image-only scans without a text layer return an empty string (no OCR).
 */
async function readPdf(raw: Buffer): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(raw));
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
}

/** Main read function: returns the file text for any supported format. */
export async function parseFileToText(abs: string): Promise<string> {
  const raw = await fs.readFile(abs);
  const ext = abs.slice(abs.lastIndexOf(".")).toLowerCase();
  switch (ext) {
    case ".json":
      return readJsonLike(raw, false);
    case ".jsonl":
      return readJsonLike(raw, true);
    case ".docx":
      return readDocx(raw);
    case ".pdf":
      return readPdf(raw);
    default:
      return readTextBuffer(raw);
  }
}

/**
 * Split markdown by headings.
 * Each heading stays at the start of its section so context is preserved.
 */
function splitMarkdownSections(text: string): string[] {
  const lines = text.split("\n");
  const sections: string[] = [];
  let current: string[] = [];
  const isHeading = (line: string) => /^#{1,6}\s/.test(line);
  for (const line of lines) {
    // Start a new block only if the current one is not empty.
    if (isHeading(line) && current.some((l) => l.trim())) {
      sections.push(current.join("\n").trim());
      current = [line];
    } else {
      current.push(line);
    }
  }
  if (current.length) sections.push(current.join("\n").trim());
  return sections.filter((s) => s.trim());
}

/** Classic window: pieces of size characters with a step of size - overlap. */
function windowChunk(text: string, size: number, overlap: number): string[] {
  const step = Math.max(size - overlap, 1);
  const out: string[] = [];
  for (let start = 0; start < text.length; start += step) {
    const chunk = text.slice(start, start + size);
    if (chunk.trim()) out.push(chunk);
    if (start + size >= text.length) break;
  }
  return out;
}

/**
 * Estimate characters per token.
 *
 * No exact tokenizer of the embedding model is available (Ollama does not
 * expose it), so the estimate is language-based: Latin ~4 chars per token,
 * Cyrillic ~2.5 (Russian is more expensive for BPE tokenizers).
 *
 * Word reference (handy when choosing a size):
 *   RU: 1 Russian word ≈ 2-4 tokens.
 *   EN: 1 English word ≈ 1-2 tokens.
 */
export function charsPerToken(text: string): number {
  const sample = text.slice(0, 4000);
  let cyrillic = 0;
  let letters = 0;
  for (const ch of sample) {
    if (/[А-Яа-яЁё]/.test(ch)) {
      cyrillic++;
      letters++;
    } else if (/[A-Za-z]/.test(ch)) {
      letters++;
    }
  }
  const share = letters ? cyrillic / letters : 0;
  // 4 chars per token for pure English, 2.5 for pure Russian.
  return 4 - 1.5 * share;
}

/** Estimate the token count of a text. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / charsPerToken(text));
}

/** Chunking options (match the chunking field of the config). */
export interface ChunkingOptions {
  size: number;
  overlap: number;
  mode: "window" | "paragraphs";
  minWords: number;
  limitParagraphs: boolean;
}

/** Word count of a text (for the paragraph minimum). */
export function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/**
 * Paragraphs and headings: a paragraph is separated by a blank line, and a
 * markdown heading always becomes its own block.
 */
export function splitBlocks(text: string): { text: string; heading: boolean }[] {
  const blocks: { text: string; heading: boolean }[] = [];
  for (const raw of text.split(/\r?\n\s*\r?\n+/)) {
    let buffer: string[] = [];
    const flush = () => {
      const joined = buffer.join("\n").trim();
      if (joined) blocks.push({ text: joined, heading: false });
      buffer = [];
    };
    for (const line of raw.split(/\r?\n/)) {
      if (/^#{1,6}\s/.test(line.trim())) {
        flush();
        blocks.push({ text: line.trim(), heading: true });
      } else {
        buffer.push(line);
      }
    }
    flush();
  }
  return blocks;
}

/** Split long text into pieces no longer than maxChars, at word boundaries. */
export function splitByWords(text: string, maxChars: number): string[] {
  const pieces: string[] = [];
  let current = "";
  for (const part of text.split(/(\s+)/)) {
    if (!part) continue;
    if (current.length + part.length > maxChars && current.trim()) {
      pieces.push(current.trimEnd());
      current = part.trimStart();
    } else {
      current += part;
    }
  }
  if (current.trim()) pieces.push(current.trimEnd());
  return pieces;
}

/** Text tail for overlap, starting at a word boundary. */
function overlapTail(text: string, chars: number): string {
  if (chars <= 0) return "";
  const tail = text.slice(-chars);
  const space = tail.search(/\s/);
  return space >= 0 ? tail.slice(space + 1) : tail;
}

/**
 * Paragraph chunking.
 *
 * Rules:
 *  - one paragraph = one chunk; a paragraph below the word minimum is merged
 *    into the next one (never dropped);
 *  - a heading always starts a new chunk;
 *  - a huge paragraph (if the limit is on) is split by words up to the chunk
 *    size, and its REMAINDER is carried into the next chunk (nothing is lost);
 *  - the overlap (in tokens) is carried into the next chunk at a word boundary.
 */
function paragraphChunks(text: string, opts: ChunkingOptions): string[] {
  const factor = charsPerToken(text);
  const maxChars = Math.max(50, Math.round(opts.size * factor));
  const overlapChars = Math.round(Math.min(opts.overlap, Math.max(0, opts.size - 1)) * factor);

  const chunks: string[] = [];
  let pending = ""; // small paragraph or remainder glued to the next chunk
  let lastTail = ""; // tail of the previous chunk for the overlap

  const emit = (piece: string) => {
    const body = piece.trim();
    if (!body) return;
    chunks.push(lastTail && overlapChars > 0 ? `${lastTail} ${body}` : body);
    lastTail = overlapChars > 0 ? overlapTail(body, overlapChars) : "";
  };

  const emitParagraph = (paragraph: string) => {
    if (!opts.limitParagraphs || paragraph.length <= maxChars) {
      emit(paragraph);
      return;
    }
    // Huge paragraph: split by words; the last remainder is NOT dropped.
    const pieces = splitByWords(paragraph, maxChars);
    for (let i = 0; i < pieces.length; i++) {
      const isLast = i === pieces.length - 1;
      if (isLast && wordCount(pieces[i]) < opts.minWords) {
        pending = pieces[i];
        return;
      }
      emit(pieces[i]);
    }
  };

  for (const block of splitBlocks(text)) {
    if (block.heading) {
      if (pending.trim()) emitParagraph(pending);
      pending = block.text; // a heading starts a new chunk
      continue;
    }
    const paragraph = pending ? `${pending}\n\n${block.text}` : block.text;
    pending = "";
    if (wordCount(paragraph) < opts.minWords) {
      pending = paragraph; // small paragraph: merge into the next one
      continue;
    }
    emitParagraph(paragraph);
  }
  if (pending.trim()) emitParagraph(pending); // never lose the tail of the file
  return chunks;
}

/**
 * Chunk text into pieces counted in TOKENS (estimated).
 * mode "window" - an even window (for .md, sections by headings first);
 * mode "paragraphs" - by paragraphs (see paragraphChunks).
 */
export function chunkText(text: string, opts: ChunkingOptions, isMarkdown: boolean): string[] {
  if (opts.mode === "paragraphs") return paragraphChunks(text, opts);

  // Convert tokens to characters for this text (language affects the estimate).
  const factor = charsPerToken(text);
  const charSize = Math.max(50, Math.round(opts.size * factor));
  const overlapTokens = Math.min(Math.max(0, opts.overlap), Math.max(0, opts.size - 1));
  const charOverlap = Math.round(overlapTokens * factor);

  if (isMarkdown) {
    const sections = splitMarkdownSections(text);
    const pieces: string[] = [];
    for (const section of sections) {
      if (section.length <= charSize) {
        pieces.push(section);
      } else {
        pieces.push(...windowChunk(section, charSize, charOverlap));
      }
    }
    // A very short file without headings may end up as one chunk - fine.
    return pieces.filter((p) => p.trim());
  }
  return windowChunk(text, charSize, charOverlap);
}

/** UUID form of the stable key (see lib/qdrant.ts for why). */
function keyToUuid(key: string): string {
  const hex = crypto.createHash("sha256").update(key, "utf-8").digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * File -> list of chunks with stable keys.
 * size/overlap are TOKENS (estimated), see chunkText.
 * relPath is relative to the source root; it goes into the key and the payload,
 * so moving the source folder elsewhere does NOT break incrementality.
 */
export function makeChunks(
  relPath: string,
  text: string,
  chunking: ChunkingOptions,
  isMarkdown: boolean,
): Chunk[] {
  const pieces = chunkText(text, chunking, isMarkdown);
  const chunks: Chunk[] = [];
  pieces.forEach((piece, index) => {
    // Same key composition as before: path|index|preview (120 chars).
    const key = `${relPath}|${index}|${piece.slice(0, 120)}`;
    chunks.push({ key, uuid: keyToUuid(key), index, text: piece });
  });
  return chunks;
}
