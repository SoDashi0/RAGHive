// =============================================================================
// lib/retrieval.ts — отбор кусков из выдачи: абсолютный порог + умная отсечка.
//
// Зачем отдельный файл: это чистая математика без Qdrant и HTTP — её легко
// проверить тестом и довайбкодить. Роут /api/search просто вызывает эти функции.
//
// Как считается отсечка (cutoff):
//   1. Абсолютный порог minScore действует всегда: всё ниже него отбрасываем.
//   2. Если включена «умная отсечка», добавляются ещё два ограничения
//      относительно ЛУЧШЕГО результата (top):
//        - не ниже доли:      top * relativeRatio
//        - не дальше отрыва:  top - absoluteGap
//      Действует самое строгое из всех ограничений (максимум из значений).
//
// Пример: top=0.80, minScore=0.3, ratio=0.7, gap=0.1 ->
//   cutoff = max(0.3, 0.56, 0.70) = 0.70.
// =============================================================================

import { RetrievalSettings } from "./types";

/** Anything that can take part in filtering must have a score. */
export interface Scored {
  score: number;
}

/** Clamp a number into a range (NaN/Infinity -> min, so bad config cannot break search). */
export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Effective cutoff for a set of weights under the given settings (0..1). */
export function effectiveCutoff(scores: number[], settings: RetrievalSettings): number {
  const top = scores.length ? Math.max(...scores) : 0;
  let cutoff = clamp(settings.minScore, 0, 1);
  if (settings.smartCutoff.enabled) {
    cutoff = Math.max(cutoff, top * clamp(settings.smartCutoff.relativeRatio, 0, 1));
    cutoff = Math.max(cutoff, top - clamp(settings.smartCutoff.absoluteGap, 0, 1));
  }
  // Округление: 0.8 - 0.1 в JS = 0.7000000000000001, из-за этого кусок
  // ровно на границе мог отсечься. 6 знаков более чем достаточно для score.
  return Math.round(cutoff * 1e6) / 1e6;
}

/** Selection result: best weight, cutoff, kept chunks, how many were dropped. */
export interface FilterResult<T extends Scored> {
  maxScore: number;
  cutoff: number;
  kept: T[];
  dropped: number;
}

/** Filter hits by the settings. Chunk order is preserved. */
export function filterByCutoff<T extends Scored>(
  hits: T[],
  settings: RetrievalSettings,
): FilterResult<T> {
  const scores = hits.map((hit) => hit.score);
  const cutoff = effectiveCutoff(scores, settings);
  const kept = hits.filter((hit) => hit.score >= cutoff);
  return {
    maxScore: scores.length ? Math.max(...scores) : 0,
    cutoff,
    kept,
    dropped: hits.length - kept.length,
  };
}
