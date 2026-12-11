// =============================================================================
// lib/importer.ts - importing chunks from JSON (the reverse of export).
//
// Supported:
//   * our raghive-chunks v1 format (older openrag-chunks and rag-console-chunks
//     are accepted too);
//   * the old chunks.json array from the Python converter ([{ id, memory, metadata }]).
//
// Logic:
//   1. Parse the file and normalize ids (Qdrant accepts UUID or uint64;
//      legacy hashes become a stable UUID derived from the content).
//   2. Vectors: when present in the file and the user chose "as-is" they are
//      uploaded; otherwise they are recomputed with the current embedder.
//   3. Target collections: one new (with a name) or several existing ones.
//   4. Write mode: "add/update" (upsert by id) or "replace everything"
//      (clear the collections first).
//   5. Optionally update the manifest so incremental indexing knows about the
//      imported files.
// =============================================================================

import crypto from "crypto";
import { registerCollection } from "./collection-registry";
import { t } from "./i18n";
import path from "path";
import { Embedder } from "./embeddings";
import { QdrantClient, QdrantPoint } from "./qdrant";
import { loadManifest, saveManifest } from "./manifest";
import { Manifest } from "./types";

/** Import cancelled by the user (distinguished from a real error). */
export class ImportCancelledError extends Error {
  constructor() {
    super(t("Импорт отменён"));
    this.name = "ImportCancelledError";
  }
}

/** Progress and pause/cancel hooks for the background job. */
export interface ImportHooks {
  /** Progress in work steps: chunks while vectorizing and chunks while uploading. */
  onProgress?: (p: {
    phase: "start" | "embed" | "upsert";
    file: string;
    stepsDone: number;
    stepsTotal: number;
  }) => void;
  /** A file was processed (successfully or with an error). */
  onFileDone?: () => void;
  /** Pause/cancel checkpoint: may wait or throw ImportCancelledError. */
  checkpoint?: () => Promise<void>;
}

/** One chunk after parsing a file. */
export interface ParsedChunk {
  id: string;
  text: string;
  source: string;
  relPath: string;
  chunkIndex: number;
  fileHash: string;
  indexedAt: string;
  vector?: number[];
}

/** A parsed import file. */
export interface ParsedImport {
  /** File name or path on disk. */
  name: string;
  /** Collection the export came from (may be empty). */
  collection: string;
  /** Embedding model from the file header (may be unknown). */
  embedding: { provider: string; model: string } | null;
  /** Whether every chunk has a vector. */
  withVectors: boolean;
  /** Vector dimension, if vectors exist. */
  dim?: number;
  chunks: ParsedChunk[];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Batch embeddings with retry: on failure the batch is halved and retried.
 * Often it is not the whole service that fails but one large batch (or a
 * momentary outage) - splitting covers both. 4xx errors (except 429) are not
 * retried: that is a wrong key/request, and splitting will not help.
 */
async function embedWithRetry(embedder: Embedder, texts: string[]): Promise<number[][]> {
  try {
    return await embedder.embed(texts);
  } catch (err) {
    const message = (err as Error).message ?? "";
    if (texts.length === 1) throw err;
    if (/HTTP 4\d\d/.test(message) && !/HTTP 429/.test(message)) throw err;
    await sleep(400);
    const mid = Math.ceil(texts.length / 2);
    const left = await embedWithRetry(embedder, texts.slice(0, mid));
    const right = await embedWithRetry(embedder, texts.slice(mid));
    return [...left, ...right];
  }
}

/** Normalize an id to what Qdrant accepts (UUID / uint64). */
export function normalizeId(raw: unknown, text: string): string {
  const value = String(raw ?? "");
  if (UUID_RE.test(value)) return value.toLowerCase();
  if (/^\d+$/.test(value)) return value;
  // Legacy (sha256 string etc.) -> a stable UUID from id + text.
  const hex = crypto.createHash("sha256").update(`${value}|${text}`, "utf-8").digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** Parse and validate one JSON file. Throws clear errors. */
export function parseImport(name: string, raw: string): ParsedImport {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(t("это не JSON"));
  }

  let collection = "";
  let embedding: { provider: string; model: string } | null = null;
  let items: any[];

  if (Array.isArray(data)) {
    // Old chunks.json: [{ id, memory, metadata: { source, chunk_index } }]
    items = data.map((it: any) => ({
      id: it?.id,
      text: it?.memory ?? it?.text,
      source: it?.metadata?.source ?? "",
      rel_path: it?.metadata?.source ?? "",
      chunk_index: it?.metadata?.chunk_index ?? 0,
      file_hash: "",
      indexed_at: "",
      vector: it?.vector,
    }));
  } else if (
    data &&
    typeof data === "object" &&
    // The new format name and the old ones (early exports) are equally valid.
    ["raghive-chunks", "openrag-chunks", "rag-console-chunks"].includes(String((data as any).format))
  ) {
    const head = data as any;
    if (Number(head.version) > 1) throw new Error(t("версия формата {version} не поддерживается", { version: head.version }));
    collection = String(head.collection ?? "");
    embedding = head.embedding?.model
      ? { provider: String(head.embedding.provider ?? "?"), model: String(head.embedding.model) }
      : null;
    items = Array.isArray(head.chunks) ? head.chunks : [];
  } else {
    throw new Error(t("незнакомый формат: ждём raghive-chunks или массив chunks.json"));
  }

  if (!items.length) throw new Error(t("в файле нет кусков"));

  const chunks: ParsedChunk[] = [];
  for (const it of items) {
    const text = String(it?.text ?? "").trim();
    if (!text) continue; // skip empty chunks
    const vector =
      Array.isArray(it?.vector) &&
      it.vector.length &&
      it.vector.every((n: unknown) => typeof n === "number" && Number.isFinite(n))
        ? (it.vector as number[])
        : undefined;
    chunks.push({
      id: normalizeId(it?.id, text),
      text,
      source: String(it?.source ?? ""),
      relPath: String(it?.rel_path ?? it?.source ?? ""),
      chunkIndex: Number(it?.chunk_index ?? 0) || 0,
      fileHash: String(it?.file_hash ?? ""),
      indexedAt: String(it?.indexed_at ?? ""),
      vector,
    });
  }
  if (!chunks.length) throw new Error(t("все куски пустые"));

  // A file counts as vectorized only if EVERY chunk has a vector.
  const withVectors = chunks.every((c) => Array.isArray(c.vector));
  const dim = withVectors ? chunks[0].vector!.length : undefined;
  if (withVectors && chunks.some((c) => c.vector!.length !== dim)) {
    throw new Error(t("векторы разной размерности"));
  }

  return { name, collection, embedding, withVectors, dim, chunks };
}

/** Short per-file summary for the import dialog. */
export interface ImportFileSummary {
  name: string;
  ok: boolean;
  error?: string;
  collection?: string;
  chunks: number;
  hasVectors: boolean;
  dim?: number;
  /** "provider/model" from the file header. */
  model?: string;
}

export function summarize(parsed: ParsedImport): ImportFileSummary {
  return {
    name: parsed.name,
    ok: true,
    collection: parsed.collection || undefined,
    chunks: parsed.chunks.length,
    hasVectors: parsed.withVectors,
    dim: parsed.dim,
    model: parsed.embedding ? `${parsed.embedding.provider}/${parsed.embedding.model}` : undefined,
  };
}

/** Where to import and how. */
export interface ImportOptions {
  target: { mode: "new"; name: string } | { mode: "existing"; collections: string[] };
  writeMode: "merge" | "replace";
  updateManifest: boolean;
  /** Vectors from another model: recompute or upload as-is. */
  vectorPolicy: "revectorize" | "as-is";
}

/** Import result. */
export interface ImportResult {
  collections: string[];
  pointsWritten: number;
  filesImported: number;
  filesFailed: number;
  revectorizedChunks: number;
  manifestUpdated: number;
  errors: { file: string; message: string }[];
}

/**
 * Run the import.
 * currentDim is only needed if something will be re-vectorized.
 */
export async function runImport(args: {
  qdrant: QdrantClient;
  embedder: Embedder;
  currentDim: number;
  files: ParsedImport[];
  options: ImportOptions;
  hooks?: ImportHooks;
}): Promise<ImportResult> {
  const { qdrant, embedder, currentDim, files, options, hooks } = args;
  const result: ImportResult = {
    collections: [],
    pointsWritten: 0,
    filesImported: 0,
    filesFailed: 0,
    revectorizedChunks: 0,
    manifestUpdated: 0,
    errors: [],
  };

  // --- 1. Target collections ------------------------------------------------
  const existing = await qdrant.listCollections();
  let targets: string[];
  if (options.target.mode === "new") {
    const name = options.target.name.trim();
    if (!name) throw new Error(t("Не задано имя новой коллекции"));
    if (existing.includes(name)) {
      throw new Error(
        t("Коллекция «{name}» уже существует — выбери другое имя или отметь её среди существующих", { name }),
      );
    }
    targets = [name];
  } else {
    targets = options.target.collections.filter((c) => existing.includes(c));
    if (!targets.length) throw new Error(t("Не выбрана ни одна существующая коллекция"));
  }

  // --- 2. The dimension each file will actually be uploaded with -------------
  const finalDim = (f: ParsedImport): number =>
    f.withVectors && options.vectorPolicy === "as-is" ? (f.dim ?? 0) : currentDim;

  // --- 3. Preparing collections ---------------------------------------------
  // A new collection is created LAZILY, on the first real write: if the import
  // fails earlier, no empty collection is left in Qdrant.
  const collectionDims = new Map<string, number>();
  for (const name of targets) {
    if (existing.includes(name)) {
      const info = await qdrant.collectionInfo(name);
      collectionDims.set(name, info.dim ?? 0);
    }
  }
  if (options.target.mode === "new") {
    const dim = finalDim(files[0]);
    if (!dim) throw new Error(t("Не удалось определить размерность векторов"));
    collectionDims.set(targets[0], dim);
  }
  const readyCollections = new Set(targets.filter((t) => existing.includes(t)));
  const usedCollections = new Set<string>();

  // "Replace everything": clear the existing targets once before uploading.
  if (options.writeMode === "replace") {
    for (const name of targets) {
      if (existing.includes(name)) await qdrant.deleteAllPoints(name);
    }
  }

  // --- 4. Work plan: count steps so progress is honest ----------------------
  const plan = files.map((file) => {
    const dim = finalDim(file);
    const compatible = targets.filter((t) => collectionDims.get(t) === dim);
    const needsEmbed = !(file.withVectors && options.vectorPolicy === "as-is");
    const steps = compatible.length * file.chunks.length + (needsEmbed ? file.chunks.length : 0);
    return { file, dim, compatible, needsEmbed, steps };
  });
  const stepsTotal = plan.reduce((sum, item) => sum + item.steps, 0);
  let stepsDone = 0;
  hooks?.onProgress?.({ phase: "start", file: "", stepsDone, stepsTotal });

  const manifest: Manifest | null = options.updateManifest ? await loadManifest() : null;
  const now = new Date().toISOString();

  for (const { file, dim, compatible, needsEmbed } of plan) {
    if (!compatible.length) {
      result.errors.push({
        file: file.name,
        message: t("размерность векторов {dim} не совпадает ни с одной целевой коллекцией", { dim: dim || "?" }),
      });
      result.filesFailed++;
      hooks?.onFileDone?.();
      continue;
    }

    try {
      // --- Vectors: from the file or computed in batches (can pause between batches)
      const vectors: number[][] = [];
      if (needsEmbed) {
        for (let i = 0; i < file.chunks.length; i += 32) {
          await hooks?.checkpoint?.();
          const batch = file.chunks.slice(i, i + 32);
          vectors.push(...(await embedWithRetry(embedder, batch.map((c) => c.text))));
          stepsDone += batch.length;
          hooks?.onProgress?.({ phase: "embed", file: file.name, stepsDone, stepsTotal });
        }
        result.revectorizedChunks += file.chunks.length;
      } else {
        for (const chunk of file.chunks) vectors.push(chunk.vector!);
      }

      const points: QdrantPoint[] = file.chunks.map((chunk, i) => ({
        id: chunk.id,
        vector: vectors[i],
        payload: {
          text: chunk.text,
          source: chunk.source,
          rel_path: chunk.relPath,
          chunk_index: chunk.chunkIndex,
          file_hash: chunk.fileHash,
          indexed_at: chunk.indexedAt || now,
        },
      }));

      // --- Upload: 128 points per collection, also with pause/cancel checkpoints
      for (const target of compatible) {
        for (let i = 0; i < points.length; i += 128) {
          await hooks?.checkpoint?.();
          // Create the new collection right before the first write.
          if (!readyCollections.has(target)) {
            await qdrant.createCollection(target, collectionDims.get(target) ?? 0);
            readyCollections.add(target);
            await registerCollection(target, "import");
          }
          const batch = points.slice(i, i + 128);
          await qdrant.upsertPoints(target, batch);
          usedCollections.add(target);
          stepsDone += batch.length;
          hooks?.onProgress?.({ phase: "upsert", file: file.name, stepsDone, stepsTotal });
        }
        result.pointsWritten += points.length;
      }
      result.filesImported++;
      hooks?.onFileDone?.();

      // Manifest: group chunks by the original file on disk.
      if (manifest) {
        const byFile = new Map<string, { ids: string[]; hash: string }>();
        for (const chunk of file.chunks) {
          if (!chunk.source || !chunk.fileHash) continue; // без хеша запись бессмысленна
          const abs = path.isAbsolute(chunk.relPath)
            ? chunk.relPath
            : path.resolve(chunk.source, chunk.relPath);
          const entry = byFile.get(abs) ?? { ids: [], hash: chunk.fileHash };
          entry.ids.push(chunk.id);
          entry.hash = chunk.fileHash;
          byFile.set(abs, entry);
        }
        for (const [abs, entry] of byFile) {
          manifest.files[abs] = {
            hash: entry.hash,
            ids: entry.ids,
            chunks: entry.ids.length,
            indexedAt: now,
          };
          result.manifestUpdated++;
        }
      }
    } catch (err) {
      // Cancellation is not a file error: rethrow so the job becomes cancelled.
      if (err instanceof ImportCancelledError) throw err;
      result.errors.push({ file: file.name, message: (err as Error).message });
      result.filesFailed++;
      hooks?.onFileDone?.();
    }
  }

  if (manifest) await saveManifest(manifest);
  result.collections = [...usedCollections];
  return result;
}
