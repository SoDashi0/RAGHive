// =============================================================================
// lib/opencode-cleanup.ts - deleting the OpenCodeRAG cache (.opencode\wiki, rag_db).
//
// The OpenCodeRAG plugin builds ITS OWN index over project files, separate from
// Qdrant. After a full RAG rebuild the old wiki cache can feed the model
// "phantom" knowledge: opencode answers from stale chunks even though Qdrant
// was rebuilt. So a full rebuild may also wipe it (opt-in, confirmed in the UI).
//
// IMPORTANT: this is NOT part of incremental indexing and never runs by itself -
// only when the user picks "Rebuild and delete cache" in the dialog.
//
// Safety: only nested folders are deleted. Drive roots, the project itself and
// its ancestors are rejected by assertSafeTarget.
// =============================================================================

import { promises as fs } from "fs";
import path from "path";

/** What is known about one cache folder - for the UI warning. */
export interface CleanupTargetInfo {
  path: string;
  exists: boolean;
  files: number;
  bytes: number;
  /** Read error (no access etc.), if any. */
  error?: string;
}

/** Recursively count files and total size (needed for an honest warning). */
async function measure(dir: string): Promise<{ files: number; bytes: number }> {
  let files = 0;
  let bytes = 0;
  const stack: string[] = [dir];
  while (stack.length) {
    const current = stack.pop()!;
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const abs = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(abs);
      } else if (entry.isFile()) {
        files++;
        try {
          bytes += (await fs.stat(abs)).size;
        } catch {
          // A file may be deleted concurrently - do not fail the count.
        }
      }
    }
  }
  return { files, bytes };
}

/** Inspect cleanup folders: do they exist, how many files and bytes inside. */
export async function inspectCleanupTargets(paths: string[]): Promise<CleanupTargetInfo[]> {
  const out: CleanupTargetInfo[] = [];
  for (const raw of paths) {
    const target = path.resolve(raw);
    try {
      const stat = await fs.stat(target);
      if (!stat.isDirectory()) {
        out.push({ path: target, exists: true, files: 0, bytes: stat.size, error: "это файл, а не папка" });
        continue;
      }
      const { files, bytes } = await measure(target);
      out.push({ path: target, exists: true, files, bytes });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      out.push({
        path: target,
        exists: false,
        files: 0,
        bytes: 0,
        error: code === "ENOENT" ? undefined : (err as Error).message,
      });
    }
  }
  return out;
}

/**
 * Catastrophe guard: only a sufficiently deep folder may be deleted.
 * Rejected: a drive root, the RAGHive project itself, its parent folders.
 */
function assertSafeTarget(raw: string): string {
  const target = path.resolve(raw);
  const parsed = path.parse(target);
  if (!parsed.root || target === parsed.root) {
    throw new Error("это корень диска — отказ");
  }
  const cwd = process.cwd();
  if (target === cwd || cwd.startsWith(target + path.sep)) {
    throw new Error("эта папка содержит сам проект RAGHive — отказ");
  }
  const depth = target
    .slice(parsed.root.length)
    .split(/[\\/]+/)
    .filter(Boolean).length;
  if (depth < 2) {
    throw new Error("слишком высоко в дереве папок — отказ");
  }
  return target;
}

/** Deletion result: what was removed, what was absent, what failed. */
export interface CleanupResult {
  removed: string[];
  absent: string[];
  failed: { path: string; message: string }[];
}

/**
 * Delete folders from the list. One failure does not stop the others and does
 * NOT break indexing: the result goes to the report and the log.
 */
export async function deleteCleanupTargets(paths: string[]): Promise<CleanupResult> {
  const result: CleanupResult = { removed: [], absent: [], failed: [] };
  for (const raw of paths) {
    let target: string;
    try {
      target = assertSafeTarget(raw);
    } catch (err) {
      result.failed.push({ path: raw, message: (err as Error).message });
      continue;
    }
    try {
      await fs.access(target);
    } catch {
      result.absent.push(target);
      continue;
    }
    try {
      // maxRetries helps when another process held the files a moment ago.
      await fs.rm(target, { recursive: true, force: false, maxRetries: 3, retryDelay: 200 });
      result.removed.push(target);
    } catch (err) {
      result.failed.push({ path: target, message: (err as Error).message });
    }
  }
  return result;
}
