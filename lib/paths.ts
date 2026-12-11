// =============================================================================
// lib/paths.ts - where the application keeps its data.
// All runtime data (config, manifest, collection metadata) lives in
// <project>/data, so it is easy to find, back up and keep out of git.
// =============================================================================

import path from "path";

/** Data root. process.cwd() is the project folder where the server runs. */
export const DATA_DIR = path.join(process.cwd(), "data");

/** Configuration file (created automatically on first run). */
export const CONFIG_PATH = path.join(DATA_DIR, "config.json");

/** Incremental indexing manifest. */
export const MANIFEST_PATH = path.join(DATA_DIR, "manifest.json");

/** Collection metadata (provider, model, dimension). */
export const COLLECTION_META_PATH = path.join(DATA_DIR, "collection-meta.json");

/** Indexing run journal (a plain JSON file that can be taken by hand). */
export const HISTORY_PATH = path.join(DATA_DIR, "history.json");
