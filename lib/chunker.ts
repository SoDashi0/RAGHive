// =============================================================================
// lib/chunker.ts — чтение файлов и нарезка на куски.
//
// Это эволюция твоего convert.py, перенесённая в Node:
//   - те же форматы: .txt .md .json .jsonl .docx (+ .pdf в 0.3)
//   - тот же fallback кодировок: UTF-8 -> cp1251 (ло́ра с Windows любит cp1251)
//   - тот же приём с JSON: парсим и вытаскиваем все строковые значения,
//     а если не распарсилось — читаем файл как обычный текст
//   - та же схема стабильного id: sha256("путь|индекс|превью")
//   - то же окно, что было в convert.py, но теперь в ТОКЕНАХ: size/overlap
//     считаются как токены (оценка по языку текста), а не символы.
//     RU: слово ≈ 2–4 токена · EN: a word ≈ 1–2 tokens.
//
// Что улучшено:
//   1. .md режется по заголовкам сначала, окно применяется к крупным секциям —
//      куски получаются «о смысле», а не «по счётчику символов».
//   2. .jsonl парсится построчно (каждая строка — отдельный JSON-объект).
//   3. .docx читается mammoth'ом — он достаёт и таблицы (convert.py терял их).
//   4. .pdf читается unpdf (pdf.js без нативной обвязки) — текст всех страниц.
//      ВНИМАНИЕ: сканы-картинки без текстового слоя дадут пустоту (OCR нет).
// =============================================================================

import crypto from "crypto";
import { promises as fs } from "fs";
import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { Chunk } from "./types";

/** Дефолтный набор расширений — как в convert.py + json/jsonl/pdf. */
export const DEFAULT_EXTENSIONS = [".txt", ".md", ".json", ".jsonl", ".docx", ".pdf"];

/** Максимальный размер читаемого файла (10 МБ) — защита от бинарного мусора. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/**
 * Чтение текста с определением кодировки.
 * Порядок: BOM (UTF-8/UTF-16) -> эвристика UTF-16 без BOM -> строгий UTF-8 ->
 * windows-1251 (русская лора с Windows) -> чтение с заменой битых символов.
 *
 * Тонкость Node: Buffer.toString("utf-8") НИКОГДА не бросает ошибку —
 * молча подставляет U+FFFD. Поэтому строгая проверка через TextDecoder(fatal).
 * И отдельная тонкость UTF-16: текст в ней часто «валиден» как UTF-8
 * (нулевые байты допустимы), поэтому нули проверяем ДО UTF-8.
 */
async function readTextBuffer(raw: Buffer): Promise<string> {
  // 1. BOM — самый надёжный признак.
  if (raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf) {
    return raw.subarray(3).toString("utf-8");
  }
  if (raw.length >= 2 && raw[0] === 0xff && raw[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(raw.subarray(2));
  }
  if (raw.length >= 2 && raw[0] === 0xfe && raw[1] === 0xff) {
    return new TextDecoder("utf-16be").decode(raw.subarray(2));
  }

  // 2. Без BOM: эвристика UTF-16 по «половине» байтов.
  //    У UTF-16LE нечётные байты почти всегда < 0x20 (0x00 у ASCII, 0x04 у кириллицы),
  //    у UTF-16BE — чётные. У обычного 8-битного текста такого перекоса нет.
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

  // 3. Строгий UTF-8, затем cp1251, затем «как есть» с заменой.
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

/** Из произвольного JSON-дерева собираем все строковые значения. Прямой перенос walk() из convert.py. */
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

/** Чтение .json/.jsonl: текст лоры из строковых значений, при ошибке — файл как есть. */
async function readJsonLike(raw: Buffer, jsonl: boolean): Promise<string> {
  const text = (await readTextBuffer(raw)).replace(/^\uFEFF/, ""); // BOM долой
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
    // JSONL: каждая строка — самостоятельный JSON. Битую строку пропускаем,
    // но не роняем весь файл (в лоре бывают служебные строки).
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

/** Чтение .docx через mammoth: текст + содержимое таблиц. */
async function readDocx(raw: Buffer): Promise<string> {
  const result = await mammoth.extractRawText({ buffer: raw });
  return result.value;
}

/**
 * Чтение .pdf: pdf.js вытаскивает текстовый слой со всех страниц.
 * mergePages: true -> один общий текст (дальше его режет обычное окно).
 * Сканы-картинки без текстового слоя вернут пустую строку (OCR мы не делаем).
 */
async function readPdf(raw: Buffer): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(raw));
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
}

/** Главная функция чтения: возвращает текст файла в любом поддерживаемом формате. */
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
 * Разбивка markdown по заголовкам.
 * Каждый заголовок остаётся в начале своей секции — контекст не теряется.
 */
function splitMarkdownSections(text: string): string[] {
  const lines = text.split("\n");
  const sections: string[] = [];
  let current: string[] = [];
  const isHeading = (line: string) => /^#{1,6}\s/.test(line);
  for (const line of lines) {
    // Новый блок начинаем только если текущий уже непуст.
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

/** Классическое окно: куски по `size` символов с шагом `size - overlap`. */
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
 * Оценка «сколько символов в среднем на один токен».
 *
 * Точного токенизатора эмбеддинг-модели у нас нет (Ollama его не отдаёт),
 * поэтому оцениваем по языку: латиница ~4 символа на токен, кириллица ~2.5
 * (русский текст для BPE-токенизаторов «дороже»).
 *
 * Ориентир по словам (так удобнее выбирать размер):
 *   RU: 1 русское слово ≈ 2–4 токена (1000 токенов ≈ 250–500 слов).
 *   EN: 1 English word ≈ 1–2 tokens (1000 tokens ≈ 500–1000 words).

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
  // 4 символа/токен для чистого английского, 2.5 для чистого русского.
  return 4 - 1.5 * share;
}

/** Оценка числа токенов в тексте. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / charsPerToken(text));
}

/** Настройки нарезки (совпадают с полем chunking конфига). */
export interface ChunkingOptions {
  size: number;
  overlap: number;
  mode: "window" | "paragraphs";
  minWords: number;
  limitParagraphs: boolean;
}

/** Сколько слов в тексте (для минимума абзаца). */
export function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/**
 * Абзацы и заголовки: абзац отделён пустой строкой,
 * заголовок markdown всегда становится отдельным блоком.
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

/** Режем длинный текст на куски не длиннее maxChars по границам слов. */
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

/** Хвост текста для нахлёста, начиная с границы слова. */
function overlapTail(text: string, chars: number): string {
  if (chars <= 0) return "";
  const tail = text.slice(-chars);
  const space = tail.search(/\s/);
  return space >= 0 ? tail.slice(space + 1) : tail;
}

/**
 * Нарезка ПО АБЗАЦАМ.
 *
 * Правила:
 *  - один абзац = один кусок; абзац меньше минимума слов клеится со следующим
 *    (не выбрасывается);
 *  - заголовок всегда начинает новый кусок;
 *  - огромный абзац (если включён лимит) режется по словам до размера куска,
 *    а его ОСТАТОК переносится в следующий кусок (ничего не теряем);
 *  - нахлёст (в токенах) переносится в начало следующего куска по границе слова.
 */
function paragraphChunks(text: string, opts: ChunkingOptions): string[] {
  const factor = charsPerToken(text);
  const maxChars = Math.max(50, Math.round(opts.size * factor));
  const overlapChars = Math.round(Math.min(opts.overlap, Math.max(0, opts.size - 1)) * factor);

  const chunks: string[] = [];
  let pending = ""; // мелкий абзац/остаток — приклеим к следующему куску
  let lastTail = ""; // хвост прошлого куска для нахлёста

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
    // Огромный абзац: режем по словам; последний остаток НЕ выбрасываем.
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
      pending = block.text; // заголовок начинает новый кусок
      continue;
    }
    const paragraph = pending ? `${pending}\n\n${block.text}` : block.text;
    pending = "";
    if (wordCount(paragraph) < opts.minWords) {
      pending = paragraph; // мелкий абзац: к следующему
      continue;
    }
    emitParagraph(paragraph);
  }
  if (pending.trim()) emitParagraph(pending); // не теряем хвост файла
  return chunks;
}

/**
 * Нарезка текста на куски В ТОКЕНАХ (оценка).
 * mode "window" — равномерное окно (для .md сначала секции по заголовкам);
 * mode "paragraphs" — по абзацам (см. paragraphChunks).
 */
export function chunkText(text: string, opts: ChunkingOptions, isMarkdown: boolean): string[] {
  if (opts.mode === "paragraphs") return paragraphChunks(text, opts);

  // Переводим токены в символы под конкретный текст (язык влияет на оценку).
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
    // Совсем короткий файл без заголовков может склеиться в один кусок — ок.
    return pieces.filter((p) => p.trim());
  }
  return windowChunk(text, charSize, charOverlap);
}

/** UUID-форма стабильного ключа (см. lib/qdrant.ts, почему UUID). */
function keyToUuid(key: string): string {
  const hex = crypto.createHash("sha256").update(key, "utf-8").digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Файл -> список кусков со стабильными ключами.
 * size/overlap задаются в ТОКЕНАХ (оценка), см. chunkText.
 * relPath — путь относительно корня источника, он попадает в ключ и в payload,
 * поэтому перенос папки-источника в другое место НЕ ломает инкрементальность.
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
    // Тот же состав ключа, что в convert.py: путь|индекс|превью(120 симв.).
    const key = `${relPath}|${index}|${piece.slice(0, 120)}`;
    chunks.push({ key, uuid: keyToUuid(key), index, text: piece });
  });
  return chunks;
}
