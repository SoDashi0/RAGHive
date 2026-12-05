// =============================================================================
// lib/history.ts — журнал прогонов индексации (data/history.json).
//
// Зачем: отчёт последнего прогона живёт в памяти и пропадает при перезапуске.
// Журнал переживает перезапуск и показывает: когда что индексировалось,
// сколько заняло, сколько было ошибок и каких.
//
// Формат: обычный JSON-массив записей, свежие сверху. Это сделано специально:
// файл можно открыть блокнотом или просто забрать и отдать кому угодно.
//
// Правила хранения задаёт пользователь (вкладка «Индексация»):
//   maxEntries  — сколько последних записей держать (0 = без ограничения);
//   maxAgeValue — самоочистка: удалять записи старше N часов/дней (0 = не чистить).
// =============================================================================

import { promises as fs } from "fs";
import { DATA_DIR, HISTORY_PATH } from "./paths";
import { HistoryEntry, HistorySettings } from "./types";
import { loadConfig } from "./config";

/** Прочитать журнал. Нет файла или он битый -> пустой журнал (не роняем приложение). */
export async function loadHistory(): Promise<HistoryEntry[]> {
  try {
    const raw = await fs.readFile(HISTORY_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]) : [];
  } catch {
    return [];
  }
}

/** Атомарная запись (tmp + rename), чтобы сбой не оставил битый файл. */
async function saveHistory(entries: HistoryEntry[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = HISTORY_PATH + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(entries, null, 1), "utf-8");
  await fs.rename(tmp, HISTORY_PATH);
}

/**
 * Чистые правила хранения (легко тестировать):
 * сортируем свежие сверху, затем по возрасту и по количеству.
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
 * Дописать прогон и применить правила хранения.
 * Никогда не роняет индексацию: история важна, но не настолько.
 */
export async function appendHistory(entry: HistoryEntry): Promise<void> {
  try {
    const config = await loadConfig();
    const entries = pruneEntries([entry, ...(await loadHistory())], config.history);
    await saveHistory(entries);
  } catch {
    // Молча: не смогли записать журнал — не повод ломать индексацию.
  }
}

/** Применить правила хранения к уже накопленному журналу (после смены настроек). */
export async function pruneHistory(settings: HistorySettings): Promise<void> {
  try {
    const entries = await loadHistory();
    const pruned = pruneEntries(entries, settings);
    if (pruned.length !== entries.length) await saveHistory(pruned);
  } catch {
    // Тоже молча: журнал не критичен.
  }
}

/** Очистить журнал целиком (кнопка в UI). */
export async function clearHistory(): Promise<void> {
  await saveHistory([]);
}
