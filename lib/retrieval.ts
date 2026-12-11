// =============================================================================
// lib/retrieval.ts - selecting chunks from hits: absolute threshold + smart cutoff.
//
// Kept separate because it is pure math with no Qdrant or HTTP, so it is easy
// to test. The /api/search route simply calls these functions.
//
// How the cutoff is computed:
//   1. The absolute threshold minScore always applies: everything below is dropped.
//   2. With smart cutoff on, two more limits are added relative to the BEST
//      result (top):
//        - at least a share:   top * relativeRatio
//        - no further than:    top - absoluteGap
//      The strictest of all limits wins (the maximum of the values).
//
// Example: top=0.80, minScore=0.3, ratio=0.7, gap=0.1 ->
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
  // Rounding: 0.8 - 0.1 in JS is 0.7000000000000001, which could drop a chunk
  // exactly at the boundary. 6 digits are more than enough for a score.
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
