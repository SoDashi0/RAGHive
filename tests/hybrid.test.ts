// Тесты гибридного поиска: стеммер, токены, BM25, нормализация и слияние.
import { describe, expect, it } from "vitest";
import { bm25Scores, fuseScores, normalizeScores, rawTokens, stemRu, tokenize } from "../lib/hybrid";

describe("стеммер и токены", () => {
  it("приводит падежи к одной основе", () => {
    expect(stemRu("таверны")).toBe("таверн");
    expect(stemRu("таверна")).toBe("таверн");
    expect(stemRu("таверны")).toBe(stemRu("таверна"));
  });

  it("не портит короткие слова", () => {
    expect(stemRu("кот")).toBe("кот");
  });

  it("токенизация: регистр, пунктуация, стемминг", () => {
    expect(tokenize("Кто такая хозяйка таверны?")).toEqual(["кто", "така", "хозяйк", "таверн"]);
  });

  it("сырые токены (для индекса Qdrant) без стемминга", () => {
    expect(rawTokens("Кто такая хозяйка таверны?")).toEqual(["кто", "такая", "хозяйка", "таверны"]);
  });
});

describe("BM25", () => {
  const docs = ["хозяйка таверны Нод", "совсем про другое", "таверна и погреб"];

  it("совпавший документ получает вес, несовпавший — ноль", () => {
    const scores = bm25Scores("таверна", docs);
    expect(scores[0]).toBeGreaterThan(0);
    expect(scores[1]).toBe(0);
    expect(scores[2]).toBeGreaterThan(0);
  });

  it("пустой запрос или пустой набор не падает", () => {
    expect(bm25Scores("", docs)).toEqual([0, 0, 0]);
    expect(bm25Scores("таверна", [])).toEqual([]);
  });
});

describe("нормализация и слияние", () => {
  it("нормализация по максимуму", () => {
    expect(normalizeScores([0, 5, 10])).toEqual([0, 0.5, 1]);
    expect(normalizeScores([0, 0])).toEqual([0, 0]);
  });

  it("weight=1 -> только смысл, weight=0 -> только слова", () => {
    expect(fuseScores([0.5], [1], 1)[0]).toBe(0.5);
    expect(fuseScores([0.5], [1], 0)[0]).toBe(1);
    expect(fuseScores([0.5], [1], 0.6)[0]).toBeCloseTo(0.7);
  });

  it("веса за диапазоном зажимаются", () => {
    expect(fuseScores([2], [-1], 0.5)[0]).toBe(0.5);
  });
});
