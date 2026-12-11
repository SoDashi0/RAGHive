// =============================================================================
// lib/manifest.ts - the record of what has already been indexed.
//
// Manifest = { "file path": { hash, ids, chunks, indexedAt } }.
//
// How incrementality works:
//   1. While walking, compute the sha256 of each file's contents.
//   2. Hash matches the manifest -> skip the file (zero embedder calls).
//   3. Hash differs -> delete that file's old points (ids from the manifest),
//      re-chunk, upload the new ones and update the record.
//   4. Files that WERE in the manifest but are gone from disk -> delete points.
//
// This removes the main drawback of a script-based pipeline: no full rebuild
// after every single-file edit. The base updates point by point, and a full
// rebuild stays an intentional "red button".
// =============================================================================

import crypto from "crypto";
import { promises as fs } from "fs";
import { Manifest } from "./types";
import { DATA_DIR, MANIFEST_PATH } from "./paths";

export const EMPTY_MANIFEST: Manifest = { files: {} };

export async function loadManifest(): Promise<Manifest> {
  try {
    const raw = await fs.readFile(MANIFEST_PATH, "utf-8");
    const parsed = JSON.parse(raw) as Manifest;
    return { files: parsed.files ?? {} };
  } catch {
    return { files: {} };
  }
}

/** Atomic write (tmp + rename) so a crash cannot leave a broken manifest. */
export async function saveManifest(manifest: Manifest): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = MANIFEST_PATH + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(manifest), "utf-8");
  await fs.rename(tmp, MANIFEST_PATH);
}

/** sha256 of the file contents - a content fingerprint, not mtime. */
export function hashBuffer(raw: Buffer): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

/** Reset the manifest (on a full rebuild). */
export async function resetManifest(): Promise<Manifest> {
  await saveManifest(EMPTY_MANIFEST);
  return { files: {} };
}
