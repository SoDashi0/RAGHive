// =============================================================================
// lib/import-job.ts - the background chunk import job.
//
// An import with re-vectorization can take minutes, and a dialog cannot stay
// open that long. So the HTTP request only STARTS the job, and the UI polls
// GET /api/import/status to draw progress in a small window in the bottom-right
// corner. The import dialog can be closed after starting.
//
// Pause and cancel are cooperative: runImport calls checkpoint() between
// batches (embeddings and upload), and checkpoint waits while paused or throws
// ImportCancelledError on cancel. An already sent request cannot be stopped
// instantly, but the current batch (32 chunks) finishes quickly.
//
// State lives on globalThis so it survives module hot reload in dev.
// =============================================================================

import { AppConfig } from "./types";
import { t } from "./i18n";
import { getEmbedder, resolveDim } from "./embeddings";
import { QdrantClient } from "./qdrant";
import {
  ImportCancelledError,
  ImportOptions,
  ImportResult,
  ParsedImport,
  runImport,
} from "./importer";

/** Import state for the UI. */
export interface ImportJob {
  status: "idle" | "running" | "paused" | "done" | "error" | "cancelled";
  phase: string;
  /** Current file. */
  current: string;
  /** Work steps: chunks while vectorizing plus chunks while uploading to each target. */
  stepsDone: number;
  stepsTotal: number;
  filesTotal: number;
  filesDone: number;
  log: string[];
  result?: ImportResult;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
  pauseRequested: boolean;
  cancelRequested: boolean;
}

function freshJob(): ImportJob {
  return {
    status: "idle",
    phase: "",
    current: "",
    stepsDone: 0,
    stepsTotal: 0,
    filesTotal: 0,
    filesDone: 0,
    log: [],
    pauseRequested: false,
    cancelRequested: false,
  };
}

function getGlobal(): { job: ImportJob } {
  const g = globalThis as typeof globalThis & { __ragImportJob?: { job: ImportJob } };
  if (!g.__ragImportJob) g.__ragImportJob = { job: freshJob() };
  return g.__ragImportJob;
}

export function getImportJob(): ImportJob {
  return getGlobal().job;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Pause/cancel checkpoint for runImport.
 * Kept separate so it can be tested without Qdrant.
 */
export function createCheckpoint(job: ImportJob): () => Promise<void> {
  return async () => {
    if (job.cancelRequested) throw new ImportCancelledError();
    while (job.pauseRequested) {
      job.status = "paused";
      await sleep(400);
      if (job.cancelRequested) throw new ImportCancelledError();
    }
    if (job.status === "paused") job.status = "running";
  };
}

/** Start the import in the background. */
export function startImportJob(args: {
  files: ParsedImport[];
  options: ImportOptions;
  config: AppConfig;
}): { started: boolean; error?: string } {
  const holder = getGlobal();
  if (holder.job.status === "running" || holder.job.status === "paused") {
    return { started: false, error: t("Импорт уже идёт — дождись его или отмени.") };
  }
  const job: ImportJob = {
    ...freshJob(),
    status: "running",
    startedAt: new Date().toISOString(),
    filesTotal: args.files.length,
    log: [t("=== Запуск импорта ===")],
  };
  holder.job = job;
  void run(job, args);
  return { started: true };
}

/** The background work itself. All errors stay in the job state. */
async function run(
  job: ImportJob,
  args: { files: ParsedImport[]; options: ImportOptions; config: AppConfig },
): Promise<void> {
  try {
    const { config, files, options } = args;
    const embedder = getEmbedder(config);
    const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);

    // The current embedder dimension is only needed if something is recomputed.
    const needsRevectorize =
      files.some((f) => !f.withVectors) ||
      (options.vectorPolicy === "revectorize" && files.some((f) => f.withVectors));
    const currentDim = needsRevectorize ? await resolveDim(embedder) : 0;

    job.phase = t("Подготовка");
    const result = await runImport({
      qdrant,
      embedder,
      currentDim,
      files,
      options,
      hooks: {
        onProgress: (p) => {
          job.stepsDone = p.stepsDone;
          job.stepsTotal = p.stepsTotal;
          job.current = p.file;
          job.phase =
            p.phase === "embed" ? t("Векторизация") : p.phase === "upsert" ? t("Заливка в Qdrant") : t("Подготовка");
        },
        onFileDone: () => {
          job.filesDone++;
        },
        checkpoint: createCheckpoint(job),
      },
    });

    job.result = result;
    job.status = "done";
    job.finishedAt = new Date().toISOString();
    job.log.push(
      t("Готово: точек {points}, файлов {files}, ошибок {errors}", { points: result.pointsWritten, files: result.filesImported, errors: result.errors.length }),
    );
  } catch (err) {
    job.finishedAt = new Date().toISOString();
    if (err instanceof ImportCancelledError) {
      job.status = "cancelled";
      job.log.push(t("Импорт отменён"));
    } else {
      job.status = "error";
      job.error = (err as Error).message;
      job.log.push(t("ФАТАЛЬНО: {error}", { error: job.error ?? "" }));
    }
  }
}

/** Pause or resume. Returns false when no import is running. */
export function setImportPaused(paused: boolean): boolean {
  const job = getGlobal().job;
  if (job.status !== "running" && job.status !== "paused") return false;
  job.pauseRequested = paused;
  if (!paused && job.status === "paused") job.status = "running";
  return true;
}

/** Request cancellation. Returns false when no import is running. */
export function cancelImportJob(): boolean {
  const job = getGlobal().job;
  if (job.status !== "running" && job.status !== "paused") return false;
  job.cancelRequested = true;
  job.pauseRequested = false;
  return true;
}
