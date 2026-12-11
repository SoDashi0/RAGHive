// =============================================================================
// lib/job.ts - the background indexing job manager.
//
// Indexing takes seconds to minutes, and an HTTP request cannot stay open
// forever. So POST /api/index only STARTS the job and returns immediately,
// while the UI polls GET /api/index/status.
//
// State lives on globalThis because Next.js re-creates modules on hot reload
// in dev, and a normal module-level variable would be reset. globalThis is
// shared across reloads, so the job survives code edits.
// =============================================================================

import { AppConfig, HistoryEntry, IndexReport } from "./types";
import { IndexOptions, runIndexing } from "./indexer";
import { appendHistory } from "./history";
import { findOpenCodeProcesses, launchOpenCode } from "./opencode-process";
import { setLang, t } from "./i18n";

export interface IndexJob {
  status: "idle" | "running" | "done" | "error" | "cancelled";
  phase: string;
  current: string;
  filesDone: number;
  filesTotal: number;
  chunksIndexed: number;
  /** Log ring buffer (the last 400 lines) - the UI draws it as a terminal. */
  log: string[];
  report?: IndexReport;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
  cancelRequested: boolean;
}

const MAX_LOG_LINES = 400;

/** Get (or create) the global job container. */
function getGlobal(): { job: IndexJob } {
  const g = globalThis as typeof globalThis & { __ragConsoleJob?: { job: IndexJob } };
  if (!g.__ragConsoleJob) {
    g.__ragConsoleJob = { job: freshJob() };
  }
  return g.__ragConsoleJob;
}

function freshJob(): IndexJob {
  return {
    status: "idle",
    phase: "",
    current: "",
    filesDone: 0,
    filesTotal: 0,
    chunksIndexed: 0,
    log: [],
    cancelRequested: false,
  };
}

export function getJob(): IndexJob {
  return getGlobal().job;
}

/** Start a job. If something is already running, politely refuse. */
export function startIndexJob(config: AppConfig, options: IndexOptions): { started: boolean; error?: string } {
  const holder = getGlobal();
  if (holder.job.status === "running") {
    return { started: false, error: t("Индексация уже идёт — дождитесь завершения.") };
  }
  // Fix the language for background messages at job start.
  setLang(config.language);
  const mode = options.fullRebuild
    ? options.cleanOpenCode
      ? t("ПОЛНАЯ ПЕРЕСБОРКА + чистка кэша OpenCodeRAG")
      : "ПОЛНАЯ ПЕРЕСБОРКА"
    : t("инкрементально");
  const job: IndexJob = {
    ...freshJob(),
    status: "running",
    startedAt: new Date().toISOString(),
    log: [t("=== Запуск индексации ({mode}) ===", { mode })],
  };
  holder.job = job;

  /** Run mode for the history journal. */
  const historyMode = (fullRebuild: boolean): HistoryEntry["mode"] =>
    fullRebuild
      ? "full"
      : options.trigger === "schedule"
        ? "schedule"
        : options.trigger === "auto"
          ? "auto"
          : "incremental";

  // Run in the background; errors do not escape - they land in the job status.
  void runIndexing(config, options, {
    onPhase: (phase) => {
      job.phase = phase;
    },
    onProgress: ({ filesDone, filesTotal, current }) => {
      job.filesDone = filesDone;
      job.filesTotal = filesTotal;
      job.current = current;
    },
    onLog: (line) => {
      job.log.push(line);
      if (job.log.length > MAX_LOG_LINES) job.log.splice(0, job.log.length - MAX_LOG_LINES);
    },
    isCancelled: () => job.cancelRequested,
  })
    .then((report) => {
      job.report = report;
      job.chunksIndexed = report.chunksAdded;
      job.status = job.cancelRequested ? "cancelled" : "done";
      job.finishedAt = new Date().toISOString();
      // Run journal (data/history.json): survives a console restart.
      void appendHistory({
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        startedAt: job.startedAt ?? job.finishedAt,
        finishedAt: job.finishedAt,
        durationMs: report.durationMs,
        mode: historyMode(report.fullRebuild),
        status: job.cancelRequested ? "cancelled" : "done",
        filesTotal: report.filesTotal,
        filesSkipped: report.filesSkipped,
        filesUpdated: report.filesUpdated,
        filesDeleted: report.filesDeleted,
        chunksAdded: report.chunksAdded,
        errors: report.errors,
      });
    })
    .catch((err: Error) => {
      job.status = "error";
      job.error = err.message;
      job.finishedAt = new Date().toISOString();
      job.log.push(t("ФАТАЛЬНО: {error}", { error: err.message }));
      void appendHistory({
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        startedAt: job.startedAt ?? job.finishedAt,
        finishedAt: job.finishedAt,
        durationMs: Math.max(0, Date.now() - Date.parse(job.startedAt ?? job.finishedAt)),
        mode: historyMode(options.fullRebuild),
        status: "error",
        filesTotal: job.filesTotal,
        filesSkipped: 0,
        filesUpdated: 0,
        filesDeleted: 0,
        chunksAdded: 0,
        errors: [],
        fatalError: err.message,
      });
    })
    .finally(() => {
      // If opencode was closed before indexing, open it again.
      if (!options.reopenOpenCode?.length) return;
      void (async () => {
        try {
          // The user may have opened it already - no second instance is needed.
          if ((await findOpenCodeProcesses()).length) return;
          const { opened } = await launchOpenCode(options.reopenOpenCode!);
          if (opened.length) job.log.push(t("opencode снова запущен: {paths}", { paths: opened.join(", ") }));
        } catch (err) {
          job.log.push(t("! не удалось открыть opencode: {error}", { error: (err as Error).message }));
        }
      })();
    });

  return { started: true };
}

/** Soft stop: the flag is checked between files, so it is not instant. */
export function cancelJob(): boolean {
  const job = getGlobal().job;
  if (job.status !== "running") return false;
  job.cancelRequested = true;
  job.log.push(t("… запрошена остановка (завершится после текущего файла)"));
  return true;
}
