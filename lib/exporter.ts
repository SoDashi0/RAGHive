// =============================================================================
// lib/exporter.ts - dumping chunks from Qdrant into JSON files.
//
// File format (raghive-chunks v1):
//   { format, version, exportedAt, collection, embedding, withVectors,
//     count, chunks: [{ id, text, source, rel_path, chunk_index,
//                       file_hash, indexed_at, vector? }] }
//
// File name: <collection>_exp_<N>.json, where N is the next free version in
// the destination folder (counted from existing _exp_* files).
// So an export never overwrites an earlier one.
// =============================================================================

import { promises as fs } from "fs";
import path from "path";
import { QdrantClient } from "./qdrant";

/** Parameters of one export. */
export interface ExportRequest {
  qdrant: QdrantClient;
  /** Which collections to export. */
  collections: string[];
  /** Whether to include vectors (the file gets much bigger). */
  withVectors: boolean;
  /** Folder to write files into. */
  destinationDir: string;
  /** Embedding model of the current collection (written into the file header). */
  embedding: { provider: string; model: string } | null;
  /** Current collection name: the model is known only for it. */
  currentCollection: string;
}

/** Result for one created file. */
export interface ExportFileResult {
  collection: string;
  file: string;
  chunks: number;
  bytes: number;
}

/** Next free path: <base>_exp_<N>.json (N = max existing + 1). */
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
    // The folder does not exist yet - the version will be 1.
  }
  return path.join(dir, `${base}_${max + 1}.json`);
}

/** Export the selected collections. Returns the created files. */
export async function exportCollections(req: ExportRequest): Promise<ExportFileResult[]> {
  const results: ExportFileResult[] = [];

  for (const collection of req.collections) {
    const chunks: unknown[] = [];

    // Scroll over all points: only the current batch is kept in memory.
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
      format: "raghive-chunks",
      version: 1,
      exportedAt: new Date().toISOString(),
      collection,
      embedding: collection === req.currentCollection ? req.embedding : null,
      withVectors: req.withVectors,
      count: chunks.length,
      chunks,
    });

    // Atomic: tmp + rename, so a crash cannot leave half-written JSON.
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
