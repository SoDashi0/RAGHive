// =============================================================================
// lib/collection-registry.ts - which collections this console created.
//
// Deleting collections from Qdrant is allowed only for "own" ones: created by
// RAGHive or imported through it. New collections are tracked in
// data/collections.json; for older ones this is estimated APPROXIMATELY from
// the payload structure (see app/api/collections/route.ts).
//
// AI access to collections (enable/disable) is stored separately, in the config.
// =============================================================================

import { promises as fs } from "fs";
import path from "path";
import { DATA_DIR } from "./paths";

export interface CollectionRecord {
  name: string;
  /** Who created it: indexing, import or a recreate from Settings. */
  createdBy: "index" | "import" | "recreate";
  createdAt: string;
}

const REGISTRY_PATH = path.join(DATA_DIR, "collections.json");

/** Read the registry (broken or missing file = empty). */
export async function loadRegistry(): Promise<CollectionRecord[]> {
  try {
    const parsed = JSON.parse(await fs.readFile(REGISTRY_PATH, "utf-8"));
    return Array.isArray(parsed?.collections) ? (parsed.collections as CollectionRecord[]) : [];
  } catch {
    return [];
  }
}

/** Record a collection created by this console (silent on failure). */
export async function registerCollection(
  name: string,
  createdBy: CollectionRecord["createdBy"],
): Promise<void> {
  try {
    const records = await loadRegistry();
    if (records.some((r) => r.name === name)) return;
    records.push({ name, createdBy, createdAt: new Date().toISOString() });
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = REGISTRY_PATH + ".tmp";
    await fs.writeFile(tmp, JSON.stringify({ collections: records }, null, 2), "utf-8");
    await fs.rename(tmp, REGISTRY_PATH);
  } catch {
    // The registry is not critical: the collection simply gets no delete button.
  }
}

/** Remove the record when the collection is deleted. */
export async function unregisterCollection(name: string): Promise<void> {
  try {
    const records = (await loadRegistry()).filter((r) => r.name !== name);
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = REGISTRY_PATH + ".tmp";
    await fs.writeFile(tmp, JSON.stringify({ collections: records }, null, 2), "utf-8");
    await fs.rename(tmp, REGISTRY_PATH);
  } catch {
    // not critical
  }
}
