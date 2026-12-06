// =============================================================================
// lib/hybrid.ts — гибридный поиск: смысл (векторы) + точные слова (BM25).
//
// Зачем: векторный поиск понимает перефраз, но слаб на точных словах (имена,
// аббревиатуры, числа). BM25 наоборот: силён на точных словах, не понимает
// синонимов. Гибрид считает оба и смешивает.
//
// Здесь только чистые функции (без Qdrant и HTTP), поэтому их легко тестировать:
//   tokenize      — текст -> нормализованные термины (с грубым русским стеммингом);
//   bm25Scores    — классический BM25 по набору документов;
//   normalizeScores / fuseScores — привести веса к 0..1 и смешать с балансом.
// =============================================================================

/**
 * Частые русские окончания. Срезаем самое длинное подходящее,
 * но только если основа останется не короче 4 букв (чтобы не испортить корень).
 */
const RU_ENDINGS = [
  "иями", "ями", "ами", "ией", "иях", "ях", "ах", "ов", "ев", "ий", "ый", "ой",
  "ая", "яя", "ое", "ее", "ые", "ие", "ыми", "ими", "ому", "ему", "ого", "его",
  "ам", "ям", "ом", "ем", "ую", "юю", "ия", "ию", "ей", "а", "я", "о", "е", "ы",
  "и", "у", "ю", "ь",
].sort((a, b) => b.length - a.length);

/** Грубый русский стеммер: «таверны» и «таверна» -> «таверн». */
export function stemRu(token: string): string {
  for (const ending of RU_ENDINGS) {
    if (token.endsWith(ending) && token.length - ending.length >= 4) {
      return token.slice(0, -ending.length);
    }
  }
  return token;
}

/** Сырые токены (нижний регистр, БЕЗ стемминга) — для полнотекстового индекса Qdrant. */
export function rawTokens(text: string, minLen = 3): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length >= minLen);
}

/** Текст -> термины: нижний регистр, разбивка по не-буквам/цифрам, стемминг. */
export function tokenize(text: string): string[] {
  return rawTokens(text, 2).map(stemRu);
}

/**
 * BM25 по набору документов для запроса.
 * k1/b — стандартные параметры насыщения и нормализации длины.
 */
export function bm25Scores(query: string, docs: string[], k1 = 1.2, b = 0.75): number[] {
  const queryTerms = [...new Set(tokenize(query))];
  const tokenized = docs.map(tokenize);
  if (!queryTerms.length || !tokenized.length) return docs.map(() => 0);

  const avgdl = tokenized.reduce((sum, tokens) => sum + tokens.length, 0) / tokenized.length || 1;

  // IDF: чем реже терм встречается в наборе, тем он важнее.
  const idf = new Map<string, number>();
  for (const term of queryTerms) {
    const df = tokenized.filter((tokens) => tokens.includes(term)).length;
    idf.set(term, Math.log(1 + (tokenized.length - df + 0.5) / (df + 0.5)));
  }

  return tokenized.map((tokens) => {
    const dl = tokens.length || 1;
    let score = 0;
    for (const term of queryTerms) {
      const tf = tokens.filter((token) => token === term).length;
      if (!tf) continue;
      score +=
        idf.get(term)! * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (dl / avgdl))));
    }
    return score;
  });
}

/** Нормализовать веса к 0..1 по максимуму (BM25 не ограничен сверху). */
export function normalizeScores(scores: number[]): number[] {
  const max = Math.max(0, ...scores);
  return max > 0 ? scores.map((score) => Math.max(0, score) / max) : scores.map(() => 0);
}

/**
 * Смешать смысловой и словесный веса: final = w*dense + (1-w)*lexical.
 * Оба входа ожидаются в 0..1; weight=1 -> только смысл, weight=0 -> только слова.
 */
export function fuseScores(dense: number[], lexical: number[], weight: number): number[] {
  const w = Math.min(1, Math.max(0, weight));
  return dense.map((denseScore, i) => {
    const denseClamped = Math.min(1, Math.max(0, denseScore));
    const lexicalClamped = Math.min(1, Math.max(0, lexical[i] ?? 0));
    return w * denseClamped + (1 - w) * lexicalClamped;
  });
}
