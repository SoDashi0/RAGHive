// =============================================================================
// lib/watcher.ts - auto-indexing: two mutually exclusive modes.
//
//   changes  - fs.watch over source folders: after file edits (with a debounce
//              pause) an incremental indexing run starts;
//   schedule - a "every N minutes/hours/days" timer: indexing on a schedule
//              (useful for network drives or rarely edited folders).
//
// Only ONE mode can be on: enabling one in the UI turns the other off, and if
// both end up enabled in the config by hand, syncAutoIndex prefers the schedule.
//
// State lives on globalThis: Next re-creates modules on hot reload in dev, and
// watchers and timers must survive code reloads.
//
// Started from instrumentation.ts (register) on server start and from the config
// save API (syncAutoIndex). The UI only displays the status.
// =============================================================================

import fs from "fs";
import { t } from "./i18n";
import path from "path";
import { AppConfig } from "./types";
import { loadConfig } from "./config";
import { getJob, startIndexJob } from "./job";

type AutoMode = "off" | "changes" | "schedule";

/** Internal state (lives globally). */
interface AutoIndexState {
  watchers: fs.FSWatcher[];
  watchedPaths: string[];
  mode: AutoMode;
  pendingChanges: number;
  debounceMs: number;
  /** Deferred run (change debounce or a retry while a job is busy). */
  timer?: NodeJS.Timeout;
  /** Schedule timer. */
  intervalTimer?: NodeJS.Timeout;
  intervalMs: number;
  nextRunAt?: string;
  lastTriggeredAt?: string;
  error?: string;
}

/** Public status for the UI (GET /api/auto-index). */
export interface AutoIndexStatus {
  mode: AutoMode;
  /** The file watcher is actually active (changes mode only). */
  running: boolean;
  watchedPaths: string[];
  pendingChanges: number;
  debounceMs: number;
  /** Schedule interval in ms (0 unless in schedule mode). */
  intervalMs: number;
  /** When the schedule fires next. */
  nextRunAt?: string;
  lastTriggeredAt?: string;
  error?: string;
}

function getState(): AutoIndexState {
  const g = globalThis as typeof globalThis & { __ragAutoIndex?: AutoIndexState };
  if (!g.__ragAutoIndex) {
    g.__ragAutoIndex = {
      watchers: [],
      watchedPaths: [],
      mode: "off",
      pendingChanges: 0,
      debounceMs: 3000,
      intervalMs: 0,
    };
  }
  return g.__ragAutoIndex;
}

export function getAutoIndexStatus(): AutoIndexStatus {
  const s = getState();
  return {
    mode: s.mode,
    running: s.watchers.length > 0,
    watchedPaths: [...s.watchedPaths],
    pendingChanges: s.pendingChanges,
    debounceMs: s.debounceMs,
    intervalMs: s.intervalMs,
    nextRunAt: s.nextRunAt,
    lastTriggeredAt: s.lastTriggeredAt,
    error: s.error,
  };
}

/**
 * Schedule interval in ms.
 * Minimum 1 minute (more frequent indexing is pointless), maximum 365 days.
 */
export function scheduleIntervalMs(every: number, unit: "minutes" | "hours" | "days"): number {
  const factor = unit === "days" ? 86_400_000 : unit === "hours" ? 3_600_000 : 60_000;
  const value = Math.round((Number.isFinite(every) ? every : 1) * factor);
  return Math.min(365 * 86_400_000, Math.max(60_000, value || 3_600_000));
}

/** Is this file relevant: an allowed extension and no excluded prefixes. */
function isRelevant(source: AppConfig["sources"][number], rel: string): boolean {
  if (!rel) return true; // no event name came - assume something changed
  const parts = rel.split(/[\\/]/).filter(Boolean);
  if (!parts.length) return true;
  if (
    parts.some((part) =>
      source.excludeDirPrefixes.some((prefix) => part.toLowerCase().startsWith(prefix)),
    )
  ) {
    return false;
  }
  const ext = path.extname(parts[parts.length - 1]).toLowerCase();
  return source.extensions.includes(ext);
}

/** Stop watchers and timers and reset the mode. */
export function stopAutoIndex(): void {
  const s = getState();
  for (const watcher of s.watchers) {
    try {
      watcher.close();
    } catch {
      // already closed - not a problem
    }
  }
  s.watchers = [];
  s.watchedPaths = [];
  s.mode = "off";
  s.pendingChanges = 0;
  s.nextRunAt = undefined;
  s.intervalMs = 0;
  if (s.timer) {
    clearTimeout(s.timer);
    s.timer = undefined;
  }
  if (s.intervalTimer) {
    clearInterval(s.intervalTimer);
    s.intervalTimer = undefined;
  }
}

/**
 * Align auto-indexing with the current config: stop the old, start the new.
 * Called on server start and after every config save.
 */
export async function syncAutoIndex(config?: AppConfig): Promise<void> {
  const cfg = config ?? (await loadConfig());
  stopAutoIndex();
  const s = getState();
  s.debounceMs = Math.max(500, cfg.autoIndex.debounceMs || 3000);
  s.error = undefined;

  // Mutual exclusion: the schedule wins if both were enabled in the config.
  s.mode = cfg.autoIndex.schedule.enabled
    ? "schedule"
    : cfg.autoIndex.enabled
      ? "changes"
      : "off";
  if (s.mode === "off") return;

  if (s.mode === "schedule") {
    s.intervalMs = scheduleIntervalMs(cfg.autoIndex.schedule.every, cfg.autoIndex.schedule.unit);
    const arm = () => {
      s.nextRunAt = new Date(Date.now() + s.intervalMs).toISOString();
    };
    arm();
    s.intervalTimer = setInterval(() => {
      arm();
      void triggerIndex("schedule");
    }, s.intervalMs);
    return;
  }

  // Changes mode: watchers over source folders.
  if (!cfg.sources.length) {
    s.error = t("Нет папок-источников — следить не за чем.");
    return;
  }
  for (const source of cfg.sources) {
    try {
      // A folder is watched recursively; a single file just as a file.
      const isDir = fs.statSync(source.path).isDirectory();
      const watcher = fs.watch(source.path, isDir ? { recursive: true } : {}, (_event, filename) => {
        if (isDir) {
          const rel = filename ? String(filename) : "";
          if (!isRelevant(source, rel)) return;
        }
        // For a file source any event matters: it was chosen explicitly.
        onFileChanged();
      });
      watcher.on("error", (err) => {
        s.error = t("Вотчер ({path}): {error}", { path: source.path, error: (err as Error).message });
      });
      s.watchers.push(watcher);
      s.watchedPaths.push(source.path);
    } catch (err) {
      s.error = t("Не удалось следить за {path}: {error}", { path: source.path, error: (err as Error).message });
    }
  }
}

/** A file changed: count it and (re)start the pause before indexing. */
function onFileChanged(): void {
  const s = getState();
  s.pendingChanges++;
  if (s.timer) clearTimeout(s.timer);
  s.timer = setTimeout(() => {
    s.timer = undefined;
    void triggerIndex("changes");
  }, s.debounceMs);
}

/** Start incremental indexing if it is not already running. */
async function triggerIndex(reason: "changes" | "schedule"): Promise<void> {
  const s = getState();
  if (s.mode === "off") return;

  const config = await loadConfig();
  if (!config.sources.length) return;

  // Indexing is already running (manual or a previous auto run) - retry later.
  if (getJob().status === "running") {
    if (!s.timer) {
      s.timer = setTimeout(() => {
        s.timer = undefined;
        void triggerIndex(reason);
      }, Math.max(s.debounceMs, 5000));
    }
    return;
  }

  const changed = s.pendingChanges;
  const result = startIndexJob(config, {
    fullRebuild: false,
    cleanOpenCode: false,
    trigger: reason === "schedule" ? "schedule" : "auto",
  });
  if (result.started) {
    s.pendingChanges = 0;
    s.lastTriggeredAt = new Date().toISOString();
    s.error = undefined;
    // A note in the job log: why it started at all.
    getJob().log.push(
      reason === "schedule"
        ? t("=== Автоиндексация: по расписанию ===")
        : t("=== Автоиндексация: изменилось файлов/событий: {n} ===", { n: changed }),
    );
  } else if (!s.timer) {
    // Race: someone started a job between the check and the start.
    s.timer = setTimeout(() => {
      s.timer = undefined;
      void triggerIndex(reason);
    }, Math.max(s.debounceMs, 5000));
  }
}
