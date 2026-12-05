// =============================================================================
// lib/exporter.ts — выгрузка чанков из Qdrant в JSON-файлы.
//
// Формат файла (rag-console-chunks v1):
//   { format, version, exportedAt, collection, embedding, withVectors,
//     count, chunks: [{ id, text, source, rel_path, chunk_index,
//                       file_hash, indexed_at, vector? }] }
//
// Имя файла: <коллекция>_exp_<N>.json, где N = следующая свободная версия
// в папке назначения (считаем по уже существующим файлам _exp_*).
// Так один и тот же экспорт никогда не перезаписывает прошлый.
// =============================================================================

import { promises as fs } from "fs";
import path from "path";
import { QdrantClient } from "./qdrant";

/** Параметры одного экспорта. */
export interface ExportRequest {
  qdrant: QdrantClient;
  /** Какие коллекции выгружать. */
  collections: string[];
  /** Включать ли векторы (файл будет намного больше). */
  withVectors: boolean;
  /** Папка, куда писать файлы. */
  destinationDir: string;
  /** Модель эмбеддингов текущей коллекции (пишется в шапку файла). */
  embedding: { provider: string; model: string } | null;
  /** Имя текущей коллекции: только для неё известна модель. */
  currentCollection: string;
}

/** Итог по одному созданному файлу. */
export interface ExportFileResult {
  collection: string;
  file: string;
  chunks: number;
  bytes: number;
}

/** Следующий свободный путь: <база>_exp_<N>.json (N = max существующий + 1). */
export async function nextExportPath(dir: string, collection: string): Promise<string> {
  const base = collection.replace(/[\\/:*?"<>|\s]+/g, "_") + "_exp";
  let max = 0;
  try {
    for (const name of await fs.readdir(dir)) {
      const lower = name.toLowerCase();
      if (!lower.startsWith(base.toLowerCase() + "_")) continue;
      if (!lower.endsWith(".json")) continue;
      const middle = name.slice(base.length + 1, -".json".length);
      if (/^\d+$/.test(middle)) max = Math.max(max, Number(middle));
    }
  } catch {
    // Папки ещё нет — значит версия будет 1.
  }
  return path.join(dir, `${base}_${max + 1}.json`);
}

/** Выгрузить выбранные коллекции. Возвращает список созданных файлов. */
export async function exportCollections(req: ExportRequest): Promise<ExportFileResult[]> {
  const results: ExportFileResult[] = [];

  for (const collection of req.collections) {
    const chunks: unknown[] = [];

    // Scroll по всем точкам: в памяти держим только текущий батч.
    await req.qdrant.scrollAll(collection, req.withVectors, (points) => {
      for (const point of points) {
        const payload = point.payload ?? {};
        chunks.push({
          id: point.id,
          text: payload.text ?? "",
          source: payload.source ?? "",
          rel_path: payload.rel_path ?? "",
          chunk_index: payload.chunk_index ?? 0,
          file_hash: payload.file_hash ?? "",
          indexed_at: payload.indexed_at ?? "",
          ...(req.withVectors ? { vector: point.vector ?? null } : {}),
        });
      }
    });

    const file = await nextExportPath(req.destinationDir, collection);
    const body = JSON.stringify({
      format: "rag-console-chunks",
      version: 1,
      exportedAt: new Date().toISOString(),
      collection,
      embedding: collection === req.currentCollection ? req.embedding : null,
      withVectors: req.withVectors,
      count: chunks.length,
      chunks,
    });

    // Атомарно: tmp + rename, чтобы сбой не оставил недописанный JSON.
    const tmp = file + ".tmp";
    await fs.writeFile(tmp, body, "utf-8");
    await fs.rename(tmp, file);

    results.push({
      collection,
      file,
      chunks: chunks.length,
      bytes: Buffer.byteLength(body, "utf-8"),
    });
  }

  return results;
}
