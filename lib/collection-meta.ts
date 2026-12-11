// =============================================================================
// lib/collection-meta.ts - the model "fingerprint" a collection was made for.
//
// Qdrant does not store arbitrary collection metadata, so it is kept in the
// neighbouring file data/collection-meta.json. The indexer compares dimension
// and model BEFORE uploading and reports a clear warning instead of failing.
// =============================================================================

import { promises as fs } from "fs";
import { CollectionMeta } from "./types";
import { COLLECTION_META_PATH, DATA_DIR } from "./paths";

export async function loadCollectionMeta(): Promise<CollectionMeta | null> {
  try {
    const raw = await fs.readFile(COLLECTION_META_PATH, "utf-8");
    return JSON.parse(raw) as CollectionMeta;
  } catch {
    return null;
  }
}

export async function saveCollectionMeta(meta: CollectionMeta): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = COLLECTION_META_PATH + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(meta, null, 2), "utf-8");
  await fs.rename(tmp, COLLECTION_META_PATH);
}

export async function clearCollectionMeta(): Promise<void> {
  try {
    await fs.unlink(COLLECTION_META_PATH);
  } catch {
    // The file may not exist - that is fine.
  }
}
