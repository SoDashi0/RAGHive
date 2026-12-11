// =============================================================================
// lib/history.ts - the journal of indexing runs (data/history.json).
//
// The last run report lives in memory and disappears on restart. The journal
// survives restarts and shows what was indexed when, how long it took and
// which errors happened.
//
// Format: a plain JSON array of entries, newest first, so the file can be
// opened in a text editor or simply taken and shared.
//
// Retention is user-configured (Indexing tab):
//   maxEntries  - how many recent entries to keep (0 = no limit);
//   maxAgeValue - self-cleanup: delete entries older than N hours/days (0 = off).
// =============================================================================

import { promises as fs } from "fs";
import { DATA_DIR, HISTORY_PATH } from "./paths";
import { HistoryEntry, HistorySettings } from "./types";
import { loadConfig } from "./config";

/** Read the journal. Missing or broken file -> empty journal (the app never crashes). */
export async function loadHistory(): Promise<HistoryEntry[]> {
  try {
    const raw = await fs.readFile(HISTORY_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]) : [];
  } catch {
    return [];
  }
}

/** Atomic write (tmp + rename) so a crash cannot leave a broken file. */
async function saveHistory(entries: HistoryEntry[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = HISTORY_PATH + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(entries, null, 1), "utf-8");
  await fs.rename(tmp, HISTORY_PATH);
}

/**
 * Pure retention rules (easy to test): sort newest first, then apply the age
 * limit and the entry limit.
 */
export function pruneEntries(
  entries: HistoryEntry[],
  settings: HistorySettings,
  now = Date.now(),
): HistoryEntry[] {
  let out = [...entries].sort(
    (a, b) => Date.parse(b.finishedAt) - Date.parse(a.finishedAt),
  );
  const hours = settings.maxAgeUnit === "days" ? settings.maxAgeValue * 24 : settings.maxAgeValue;
  if (hours > 0) {
    const maxAgeMs = hours * 3600_000;
    out = out.filter((entry) => now - Date.parse(entry.finishedAt) <= maxAgeMs);
  }
  if (settings.maxEntries > 0) {
    out = out.slice(0, settings.maxEntries);
  }
  return out;
}

/**
 * Append a run and apply the retention rules.
 * Never fails indexing: history matters, but not that much.
 */
export async function appendHistory(entry: HistoryEntry): Promise<void> {
  try {
    const config = await loadConfig();
    const entries = pruneEntries([entry, ...(await loadHistory())], config.history);
    await saveHistory(entries);
  } catch {
    // Silent: a failed journal write must not break indexing.
  }
}

/** Apply the retention rules to the existing journal (after settings change). */
export async function pruneHistory(settings: HistorySettings): Promise<void> {
  try {
    const entries = await loadHistory();
    const pruned = pruneEntries(entries, settings);
    if (pruned.length !== entries.length) await saveHistory(pruned);
  } catch {
    // Also silent: the journal is not critical.
  }
}

/** Clear the whole journal (a UI button). */
export async function clearHistory(): Promise<void> {
  await saveHistory([]);
}
