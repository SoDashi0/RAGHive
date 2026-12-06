// Тесты отбора выдачи: абсолютный порог + умная отсечка.
import { describe, expect, it } from "vitest";
import { effectiveCutoff, filterByCutoff } from "../lib/retrieval";
import { RetrievalSettings } from "../lib/types";

/** Настройки с нужными переопределениями. */
function settings(over: Partial<RetrievalSettings> = {}): RetrievalSettings {
  return {
    limit: 6,
    minScore: 0.3,
    smartCutoff: { enabled: false, relativeRatio: 0.7, absoluteGap: 0.1 },
    hybrid: { mode: "off", weight: 0.6 },
    ...over,
  };
}

describe("отбор выдачи", () => {
  it("абсолютный порог отсекает слабые куски", () => {
    const r = filterByCutoff([{ score: 0.9 }, { score: 0.2 }], settings());
    expect(r.cutoff).toBe(0.3);
    expect(r.maxScore).toBe(0.9);
    expect(r.kept.length).toBe(1);
    expect(r.dropped).toBe(1);
  });

  it("умная отсечка берёт самое строгое из ограничений", () => {
    // top=0.8: max(0.3, 0.8*0.7=0.56, 0.8-0.1=0.7) = 0.7
    const r = filterByCutoff(
      [{ score: 0.8 }, { score: 0.7 }, { score: 0.5 }],
      settings({ smartCutoff: { enabled: true, relativeRatio: 0.7, absoluteGap: 0.1 } }),
    );
    expect(r.cutoff).toBeCloseTo(0.7);
    expect(r.kept.length).toBe(2);
  });

  it("пустая выдача не ломается", () => {
    const r = filterByCutoff([], settings());
    expect(r.maxScore).toBe(0);
    expect(r.cutoff).toBe(0.3);
    expect(r.kept.length).toBe(0);
  });

  it("мусор в настройках (NaN) не ломает отсечку", () => {
    expect(effectiveCutoff([0.5], settings({ minScore: NaN }))).toBe(0);
  });

  it("умная отсечка при нулевом лучшем весе просто даёт порог", () => {
    expect(
      effectiveCutoff([0], settings({ smartCutoff: { enabled: true, relativeRatio: 0.7, absoluteGap: 0.1 } })),
    ).toBe(0.3);
  });
});
