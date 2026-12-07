// =============================================================================
// lib/import-job.ts — фоновая задача импорта чанков.
//
// Зачем: импорт с перевекторизацией может идти минуты, а держать окно
// открытым нельзя. Поэтому HTTP-запрос только ЗАПУСКАЕТ задачу, а прогресс
// UI опрашивает через GET /api/import/status и рисует в маленьком окне
// в правом нижнем углу. Окно импорта после запуска можно закрыть.
//
// Пауза и отмена — кооперативные: runImport вызывает checkpoint() между
// пачками (эмбеддинги и заливка), а checkpoint ждёт на паузе или бросает
// ImportCancelledError при отмене. Мгновенно остановить уже отправленный
// запрос нельзя, но текущая пачка (32 куска) доделается быстро.
//
// Состояние на globalThis: переживает hot-reload модулей в dev-режиме.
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

/** Состояние импорта для UI. */
export interface ImportJob {
  status: "idle" | "running" | "paused" | "done" | "error" | "cancelled";
  phase: string;
  /** Текущий файл. */
  current: string;
  /** Шаги работы: куски при векторизации + куски при заливке в каждую цель. */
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
 * Точка паузы/отмены для runImport.
 * Вынесена отдельно, чтобы её можно было проверить тестом без Qdrant.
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

/** Запуск импорта в фоне. */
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

/** Сама работа в фоне. Все ошибки остаются в состоянии задачи. */
async function run(
  job: ImportJob,
  args: { files: ParsedImport[]; options: ImportOptions; config: AppConfig },
): Promise<void> {
  try {
    const { config, files, options } = args;
    const embedder = getEmbedder(config);
    const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);

    // Размерность текущего эмбеддера нужна, только если что-то будет пересчитано.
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

/** Поставить/снять паузу. Возвращает false, если импорт не идёт. */
export function setImportPaused(paused: boolean): boolean {
  const job = getGlobal().job;
  if (job.status !== "running" && job.status !== "paused") return false;
  job.pauseRequested = paused;
  if (!paused && job.status === "paused") job.status = "running";
  return true;
}

/** Запросить отмену. Возвращает false, если импорт не идёт. */
export function cancelImportJob(): boolean {
  const job = getGlobal().job;
  if (job.status !== "running" && job.status !== "paused") return false;
  job.cancelRequested = true;
  job.pauseRequested = false;
  return true;
}
