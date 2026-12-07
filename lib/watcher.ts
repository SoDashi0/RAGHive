// =============================================================================
// lib/watcher.ts — автоиндексация: два взаимоисключающих режима.
//
//   changes  — fs.watch за папками-источниками: после правок файлов (с паузой
//              debounce) запускается инкрементальная индексация;
//   schedule — таймер «каждые N минут/часов/дней»: индексация по расписанию
//              (полезно, когда папки на сетевом диске или правки редкие).
//
// Одновременно может быть включён только ОДИН режим: UI при включении одного
// гасит второй, а если оба окажутся включены в конфиге руками, syncAutoIndex
// выберет расписание.
//
// Состояние живёт на globalThis: Next в dev-режиме пересоздаёт модули при
// hot-reload, а вотчеры и таймеры должны пережить перезагрузку кода.
//
// Запуск: instrumentation.ts (register) при старте сервера + API сохранения
// конфига (syncAutoIndex). Вкладка «Авто» только показывает статус.
// =============================================================================

import fs from "fs";
import { t } from "./i18n";
import path from "path";
import { AppConfig } from "./types";
import { loadConfig } from "./config";
import { getJob, startIndexJob } from "./job";

type AutoMode = "off" | "changes" | "schedule";

/** Внутреннее состояние (живёт глобально). */
interface AutoIndexState {
  watchers: fs.FSWatcher[];
  watchedPaths: string[];
  mode: AutoMode;
  pendingChanges: number;
  debounceMs: number;
  /** Отложенный запуск (debounce изменений или повтор при занятой задаче). */
  timer?: NodeJS.Timeout;
  /** Таймер расписания. */
  intervalTimer?: NodeJS.Timeout;
  intervalMs: number;
  nextRunAt?: string;
  lastTriggeredAt?: string;
  error?: string;
}

/** Публичный статус для вкладки «Авто» (GET /api/auto-index). */
export interface AutoIndexStatus {
  mode: AutoMode;
  /** Вотчер файлов реально активен (только в режиме changes). */
  running: boolean;
  watchedPaths: string[];
  pendingChanges: number;
  debounceMs: number;
  /** Интервал расписания в мс (0, если режим не schedule). */
  intervalMs: number;
  /** Когда сработает расписание в следующий раз. */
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
 * Интервал расписания в мс.
 * Минимум 1 минута (чаще индексировать бессмысленно), максимум 365 дней.
 */
export function scheduleIntervalMs(every: number, unit: "minutes" | "hours" | "days"): number {
  const factor = unit === "days" ? 86_400_000 : unit === "hours" ? 3_600_000 : 60_000;
  const value = Math.round((Number.isFinite(every) ? every : 1) * factor);
  return Math.min(365 * 86_400_000, Math.max(60_000, value || 3_600_000));
}

/** Нужен ли нам этот файл: расширение из источника и нет запрещённых префиксов. */
function isRelevant(source: AppConfig["sources"][number], rel: string): boolean {
  if (!rel) return true; // имя события не пришло — считаем, что что-то изменилось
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

/** Остановить вотчеры, таймеры и сбросить режим. */
export function stopAutoIndex(): void {
  const s = getState();
  for (const watcher of s.watchers) {
    try {
      watcher.close();
    } catch {
      // уже закрыт — не страшно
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
 * Привести автоиндексацию к текущему конфигу: остановить старое, запустить новое.
 * Вызывается при старте сервера и после каждого сохранения конфига.
 */
export async function syncAutoIndex(config?: AppConfig): Promise<void> {
  const cfg = config ?? (await loadConfig());
  stopAutoIndex();
  const s = getState();
  s.debounceMs = Math.max(500, cfg.autoIndex.debounceMs || 3000);
  s.error = undefined;

  // Взаимоисключение: расписание главнее, если в конфиге включили оба.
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

  // Режим «по изменениям»: вотчеры на папки-источники.
  if (!cfg.sources.length) {
    s.error = t("Нет папок-источников — следить не за чем.");
    return;
  }
  for (const source of cfg.sources) {
    try {
      // Папку слушаем рекурсивно, один файл — просто как файл.
      const isDir = fs.statSync(source.path).isDirectory();
      const watcher = fs.watch(source.path, isDir ? { recursive: true } : {}, (_event, filename) => {
        if (isDir) {
          const rel = filename ? String(filename) : "";
          if (!isRelevant(source, rel)) return;
        }
        // Для источника-файла любое событие важно: он выбран явно.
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

/** Изменение файла: копим счётчик и (пере)запускаем паузу перед индексацией. */
function onFileChanged(): void {
  const s = getState();
  s.pendingChanges++;
  if (s.timer) clearTimeout(s.timer);
  s.timer = setTimeout(() => {
    s.timer = undefined;
    void triggerIndex("changes");
  }, s.debounceMs);
}

/** Запуск инкрементальной индексации, если она ещё не идёт. */
async function triggerIndex(reason: "changes" | "schedule"): Promise<void> {
  const s = getState();
  if (s.mode === "off") return;

  const config = await loadConfig();
  if (!config.sources.length) return;

  // Индексация уже идёт (кнопкой или прошлым автозапуском) — подождём и повторим.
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
    // Заметка в логе задачи: почему она вообще запустилась.
    getJob().log.push(
      reason === "schedule"
        ? t("=== Автоиндексация: по расписанию ===")
        : t("=== Автоиндексация: изменилось файлов/событий: {n} ===", { n: changed }),
    );
  } else if (!s.timer) {
    // Гонка: кто-то запустил задачу между проверкой и стартом.
    s.timer = setTimeout(() => {
      s.timer = undefined;
      void triggerIndex(reason);
    }, Math.max(s.debounceMs, 5000));
  }
}
