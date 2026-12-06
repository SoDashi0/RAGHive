// =============================================================================
// lib/importer.ts — импорт чанков из JSON (обратная операция экспорта).
//
// Поддерживаются:
//   * наш формат rag-console-chunks v1;
//   * старый массив chunks.json от convert.py ([{ id, memory, metadata }]).
//
// Логика:
//   1. Разбираем файл и нормализуем id (Qdrant принимает UUID или uint64;
//      легаси-хеши превращаем в стабильный UUID от содержимого).
//   2. Векторы: если они есть в файле и пользователь выбрал «как есть» —
//      заливаем их; иначе пересчитываем текущим эмбеддером.
//   3. Выбираем целевые коллекции: одну новую (с именем) или несколько
//      существующих.
//   4. Режим записи: «добавить/обновить» (upsert по id) или «заменить всё»
//      (сначала очистить коллекции).
//   5. По желанию обновляем манифест, чтобы инкрементальная индексация
//      знала об импортированных файлах.
// =============================================================================

import crypto from "crypto";
import path from "path";
import { Embedder, embedInBatches } from "./embeddings";
import { QdrantClient, QdrantPoint } from "./qdrant";
import { loadManifest, saveManifest } from "./manifest";
import { Manifest } from "./types";

/** Один кусок после разбора файла. */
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

/** Разобранный файл импорта. */
export interface ParsedImport {
  /** Имя файла или путь на диске. */
  name: string;
  /** Коллекция, из которой делали экспорт (может быть пустой). */
  collection: string;
  /** Модель эмбеддингов из шапки файла (может быть неизвестна). */
  embedding: { provider: string; model: string } | null;
  /** Есть ли векторы у всех кусков. */
  withVectors: boolean;
  /** Размерность векторов, если они есть. */
  dim?: number;
  chunks: ParsedChunk[];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Привести id к виду, который примет Qdrant (UUID / uint64). */
export function normalizeId(raw: unknown, text: string): string {
  const value = String(raw ?? "");
  if (UUID_RE.test(value)) return value.toLowerCase();
  if (/^\d+$/.test(value)) return value;
  // Легаси (sha256-строка и т.п.) -> стабильный UUID от id+текста.
  const hex = crypto.createHash("sha256").update(`${value}|${text}`, "utf-8").digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** Разобрать и провалидировать один JSON-файл. Бросает понятные ошибки. */
export function parseImport(name: string, raw: string): ParsedImport {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("это не JSON");
  }

  let collection = "";
  let embedding: { provider: string; model: string } | null = null;
  let items: any[];

  if (Array.isArray(data)) {
    // Старый chunks.json: [{ id, memory, metadata: { source, chunk_index } }]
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
  } else if (data && typeof data === "object" && (data as any).format === "rag-console-chunks") {
    const head = data as any;
    if (Number(head.version) > 1) throw new Error(`версия формата ${head.version} не поддерживается`);
    collection = String(head.collection ?? "");
    embedding = head.embedding?.model
      ? { provider: String(head.embedding.provider ?? "?"), model: String(head.embedding.model) }
      : null;
    items = Array.isArray(head.chunks) ? head.chunks : [];
  } else {
    throw new Error("незнакомый формат: ждём rag-console-chunks или массив chunks.json");
  }

  if (!items.length) throw new Error("в файле нет кусков");

  const chunks: ParsedChunk[] = [];
  for (const it of items) {
    const text = String(it?.text ?? "").trim();
    if (!text) continue; // пустые куски пропускаем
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
  if (!chunks.length) throw new Error("все куски пустые");

  // Векторами считаем файл, только если они есть у КАЖДОГО куска.
  const withVectors = chunks.every((c) => Array.isArray(c.vector));
  const dim = withVectors ? chunks[0].vector!.length : undefined;
  if (withVectors && chunks.some((c) => c.vector!.length !== dim)) {
    throw new Error("векторы разной размерности");
  }

  return { name, collection, embedding, withVectors, dim, chunks };
}

/** Короткая сводка по файлу для окна импорта. */
export interface ImportFileSummary {
  name: string;
  ok: boolean;
  error?: string;
  collection?: string;
  chunks: number;
  hasVectors: boolean;
  dim?: number;
  /** «provider/model» из шапки файла. */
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

/** Куда импортировать и как. */
export interface ImportOptions {
  target: { mode: "new"; name: string } | { mode: "existing"; collections: string[] };
  writeMode: "merge" | "replace";
  updateManifest: boolean;
  /** Векторы из файла от другой модели: пересчитать или залить как есть. */
  vectorPolicy: "revectorize" | "as-is";
}

/** Итог импорта. */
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
 * Запустить импорт.
 * currentDim нужен, только если что-то будет перевекторизоваться.
 */
export async function runImport(args: {
  qdrant: QdrantClient;
  embedder: Embedder;
  currentDim: number;
  files: ParsedImport[];
  options: ImportOptions;
}): Promise<ImportResult> {
  const { qdrant, embedder, currentDim, files, options } = args;
  const result: ImportResult = {
    collections: [],
    pointsWritten: 0,
    filesImported: 0,
    filesFailed: 0,
    revectorizedChunks: 0,
    manifestUpdated: 0,
    errors: [],
  };

  // --- 1. Целевые коллекции -------------------------------------------------
  const existing = await qdrant.listCollections();
  let targets: string[];
  if (options.target.mode === "new") {
    const name = options.target.name.trim();
    if (!name) throw new Error("Не задано имя новой коллекции");
    if (existing.includes(name)) {
      throw new Error(
        `Коллекция «${name}» уже существует — выбери другое имя или отметь её среди существующих`,
      );
    }
    targets = [name];
  } else {
    targets = options.target.collections.filter((c) => existing.includes(c));
    if (!targets.length) throw new Error("Не выбрана ни одна существующая коллекция");
  }

  // --- 2. Размерность, с которой каждый файл реально зальётся ----------------
  const finalDim = (f: ParsedImport): number =>
    f.withVectors && options.vectorPolicy === "as-is" ? (f.dim ?? 0) : currentDim;

  // --- 3. Подготовка коллекций ----------------------------------------------
  const collectionDims = new Map<string, number>();
  for (const name of targets) {
    if (existing.includes(name)) {
      const info = await qdrant.collectionInfo(name);
      collectionDims.set(name, info.dim ?? 0);
    }
  }
  if (options.target.mode === "new") {
    const dim = finalDim(files[0]);
    if (!dim) throw new Error("Не удалось определить размерность векторов");
    await qdrant.createCollection(targets[0], dim);
    collectionDims.set(targets[0], dim);
  }
  result.collections.push(...targets);

  // «Заменить всё»: чистим каждую цель один раз до заливки.
  if (options.writeMode === "replace") {
    for (const name of targets) await qdrant.deleteAllPoints(name);
  }

  // --- 4. Файлы -------------------------------------------------------------
  const manifest: Manifest | null = options.updateManifest ? await loadManifest() : null;
  const now = new Date().toISOString();

  for (const file of files) {
    const dim = finalDim(file);
    const compatible = targets.filter((t) => collectionDims.get(t) === dim);
    if (!compatible.length) {
      result.errors.push({
        file: file.name,
        message: `размерность векторов ${dim || "?"} не совпадает ни с одной целевой коллекцией`,
      });
      result.filesFailed++;
      continue;
    }

    try {
      let vectors: number[][];
      if (file.withVectors && options.vectorPolicy === "as-is") {
        vectors = file.chunks.map((c) => c.vector!);
      } else {
        vectors = await embedInBatches(
          embedder,
          file.chunks.map((c) => c.text),
          32,
        );
        result.revectorizedChunks += file.chunks.length;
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

      for (const target of compatible) {
        await qdrant.upsertPoints(target, points);
        result.pointsWritten += points.length;
      }
      result.filesImported++;

      // Манифест: группируем куски по исходному файлу на диске.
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
      result.errors.push({ file: file.name, message: (err as Error).message });
      result.filesFailed++;
    }
  }

  if (manifest) await saveManifest(manifest);
  return result;
}
