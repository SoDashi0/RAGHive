// =============================================================================
// lib/hybrid.ts - hybrid search: meaning (vectors) + exact words (BM25).
//
// Vector search understands paraphrases but is weak on exact words (names,
// acronyms, numbers). BM25 is the opposite: strong on exact words but blind to
// synonyms. The hybrid computes both and blends them.
//
// Only pure functions here (no Qdrant, no HTTP), so they are easy to test:
//   tokenize      - text -> normalized terms (with a crude Russian stemmer);
//   bm25Scores    - classic BM25 over a set of documents;
//   normalizeScores / fuseScores - scale weights to 0..1 and blend by balance.
// =============================================================================

/**
 * Common Russian endings. The longest match is stripped, but only if the stem
 * stays at least 4 letters long (so the root is not damaged).
 */
const RU_ENDINGS = [
  "иями", "ями", "ами", "ией", "иях", "ях", "ах", "ов", "ев", "ий", "ый", "ой",
  "ая", "яя", "ое", "ее", "ые", "ие", "ыми", "ими", "ому", "ему", "ого", "его",
  "ам", "ям", "ом", "ем", "ую", "юю", "ия", "ию", "ей", "а", "я", "о", "е", "ы",
  "и", "у", "ю", "ь",
].sort((a, b) => b.length - a.length);

/** Crude Russian stemmer: inflected forms collapse to one stem. */
export function stemRu(token: string): string {
  for (const ending of RU_ENDINGS) {
    if (token.endsWith(ending) && token.length - ending.length >= 4) {
      return token.slice(0, -ending.length);
    }
  }
  return token;
}

/** Raw tokens (lowercase, NO stemming) - for the Qdrant full-text index. */
export function rawTokens(text: string, minLen = 3): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length >= minLen);
}

/** Text -> terms: lowercase, split on non-letters/digits, stemming. */
export function tokenize(text: string): string[] {
  return rawTokens(text, 2).map(stemRu);
}

/**
 * BM25 over a set of documents for a query.
 * k1/b are the standard saturation and length-normalization parameters.
 */
export function bm25Scores(query: string, docs: string[], k1 = 1.2, b = 0.75): number[] {
  const queryTerms = [...new Set(tokenize(query))];
  const tokenized = docs.map(tokenize);
  if (!queryTerms.length || !tokenized.length) return docs.map(() => 0);

  const avgdl = tokenized.reduce((sum, tokens) => sum + tokens.length, 0) / tokenized.length || 1;

  // IDF: the rarer a term in the set, the more it matters.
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

/** Scale weights to 0..1 by the maximum (BM25 has no upper bound). */
export function normalizeScores(scores: number[]): number[] {
  const max = Math.max(0, ...scores);
  return max > 0 ? scores.map((score) => Math.max(0, score) / max) : scores.map(() => 0);
}

/**
 * Blend semantic and word weights: final = w*dense + (1-w)*lexical.
 * Both inputs are expected in 0..1; weight=1 means meaning only, 0 means words only.
 */
export function fuseScores(dense: number[], lexical: number[], weight: number): number[] {
  const w = Math.min(1, Math.max(0, weight));
  return dense.map((denseScore, i) => {
    const denseClamped = Math.min(1, Math.max(0, denseScore));
    const lexicalClamped = Math.min(1, Math.max(0, lexical[i] ?? 0));
    return w * denseClamped + (1 - w) * lexicalClamped;
  });
}
