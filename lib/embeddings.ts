// =============================================================================
// lib/embeddings.ts - embedding providers.
//
// The indexer does not care WHO computes the vectors: it talks to the
// Embedder interface { dim, embed(texts) }. Today that is a local server,
// an OpenAI-compatible API or a mock; another provider means one more case.
//
// Three providers:
//   ollama ("local server") - first the native POST {base}/api/embed (Ollama),
//            on 404 the OpenAI-compatible {base}/v1/embeddings
//            (vLLM, LM Studio, llama.cpp, ...) -> {data:[{embedding}]}
//   openai ("cloud API")    - OpenAI-compatible POST {base}/embeddings
//            (OpenAI, Voyage, Jina, Gemini compat, ...)
//   mock   - a deterministic vector from sha256(text), no network.
//            Useful for testing the WHOLE pipeline (chunking, Qdrant, search)
//            without spending keys or needing a local server. Its vectors carry no meaning.
// =============================================================================

import crypto from "crypto";
import { t } from "./i18n";
import { AppConfig } from "./types";

/** Single embedder interface for the indexer and search. */
export interface Embedder {
  /** Provider id (stored in collection metadata). */
  readonly providerId: string;
  /** Model name (stored in collection metadata - this is the "fingerprint"). */
  readonly model: string;
  /** Vector dimension, resolved up front so a collection of the right size can be created. */
  readonly dim: number;
  /** Compute vectors for a batch of texts. Response order matches input order. */
  embed(texts: string[]): Promise<number[][]>;
}

/** Shared helper: POST with a timeout and a clear error. */
async function postJson(url: string, body: unknown, headers: Record<string, string> = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(t("HTTP {status} от {url}: {text}", { status: res.status, url, text: text.slice(0, 300) }));
    }
    return JSON.parse(text);
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(t("Таймаут запроса к {url}", { url }));
    }
    // undici hides the real cause in err.cause (ECONNREFUSED, ECONNRESET...).
    // Without it the user only sees a useless "fetch failed".
    const cause = (err as { cause?: { code?: string; message?: string } }).cause;
    if (cause) {
      throw new Error(
        t("Не удалось связаться с {url}: {reason}", { url, reason: [cause.code, cause.message].filter(Boolean).join(" ") }),
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** L2 normalization - the same preprocessing for all providers. */
function normalize(vec: number[]): number[] {
  let sum = 0;
  for (const v of vec) sum += v * v;
  const norm = Math.sqrt(sum) || 1;
  return vec.map((v) => v / norm);
}

/**
 * "Local server" provider.
 * Understands Ollama (/api/embed) and any OpenAI-compatible server
 * (vLLM, LM Studio, llama.cpp): on a 404 from /api/embed it tries /v1/embeddings.
 */
class LocalEmbedder implements Embedder {
  readonly providerId = "ollama";
  constructor(private config: AppConfig) {}
  get model() {
    return this.config.embedding.ollama.model;
  }
  get dim() {
    if (this._dim) return this._dim;
    throw new Error(t("Размерность ещё неизвестна — сначала вызовите probeDim()"));
  }
  private _dim?: number;

  /** Parse the response of an OpenAI-compatible /embeddings endpoint. */
  private static parseOpenAI(data: any, texts: string[]): number[][] {
    const items = data?.data;
    if (!Array.isArray(items) || items.length !== texts.length) {
      throw new Error(t("Сервер вернул неожиданный формат: {data}", { data: JSON.stringify(data).slice(0, 200) }));
    }
    // Some APIs return items out of order - sort by index.
    items.sort((a: any, b: any) => (a.index ?? 0) - (b.index ?? 0));
    return items.map((it: any) => it.embedding as number[]);
  }

  async embed(texts: string[]): Promise<number[][]> {
    const { baseUrl, model } = this.config.embedding.ollama;
    const base = baseUrl.replace(/\/+$/, "");
    let vectors: number[][];

    try {
      // Native Ollama path.
      const data = await postJson(`${base}/api/embed`, { model, input: texts });
      const emb = data?.embeddings;
      if (!Array.isArray(emb) || emb.length !== texts.length) {
        throw new Error(
          t("Ollama вернула неожиданный формат ответа: {data}", { data: JSON.stringify(data).slice(0, 200) }),
        );
      }
      vectors = emb;
    } catch (err) {
      // Not Ollama (vLLM / LM Studio / llama.cpp): /api/embed returns 404.
      if (!/HTTP 404/.test((err as Error).message)) throw err;
      const apiBase = base.endsWith("/v1") ? base : `${base}/v1`;
      const data = await postJson(`${apiBase}/embeddings`, { model, input: texts });
      vectors = LocalEmbedder.parseOpenAI(data, texts);
    }

    if (!this._dim) this._dim = vectors[0].length;
    return vectors.map(normalize);
  }
  async probeDim(): Promise<number> {
    await this.embed(["probe"]);
    return this._dim!;
  }
}

/** OpenAI-compatible API provider. */
class OpenAIEmbedder implements Embedder {
  readonly providerId = "openai";
  constructor(private config: AppConfig) {}
  get model() {
    return this.config.embedding.openai.model;
  }
  get dim() {
    if (this._dim) return this._dim;
    throw new Error(t("Размерность API ещё неизвестна — сначала вызовите probeDim()"));
  }
  private _dim?: number;
  async embed(texts: string[]): Promise<number[][]> {
    const { baseUrl, apiKey, model } = this.config.embedding.openai;
    if (!apiKey) throw new Error(t("Не задан API-ключ (вкладка «Эмбеддер»)"));
    const data = await postJson(
      `${baseUrl.replace(/\/+$/, "")}/embeddings`,
      { model, input: texts },
      { Authorization: `Bearer ${apiKey}` },
    );
    const items = data?.data;
    if (!Array.isArray(items) || items.length !== texts.length) {
      throw new Error(t("API вернул неожиданный формат: {data}", { data: JSON.stringify(data).slice(0, 200) }));
    }
    // Some APIs return items out of order - sort by index.
    items.sort((a: any, b: any) => (a.index ?? 0) - (b.index ?? 0));
    const vectors = items.map((it: any) => it.embedding as number[]);
    if (!this._dim) this._dim = vectors[0].length;
    return vectors.map(normalize);
  }
  async probeDim(): Promise<number> {
    await this.embed(["probe"]);
    return this._dim!;
  }
}

/** Test provider: sha256(text) -> a pseudo-random normalized vector. */
class MockEmbedder implements Embedder {
  readonly providerId = "mock";
  readonly model = "mock-hash";
  constructor(private config: AppConfig) {}
  get dim() {
    return this.config.embedding.mock.dim;
  }
  async embed(texts: string[]): Promise<number[][]> {
    const dim = this.config.embedding.mock.dim;
    return texts.map((text) => {
      // Determinism matters: the same text must give the same vector,
      // otherwise incremental indexing (and stable ids) lose their meaning.
      let seed = crypto.createHash("sha256").update(text, "utf-8").digest();
      const vec: number[] = [];
      while (vec.length < dim) {
        for (let i = 0; i < seed.length && vec.length < dim; i++) {
          vec.push((seed[i] / 255) * 2 - 1);
        }
        seed = crypto.createHash("sha256").update(seed).digest();
      }
      return normalize(vec);
    });
  }
  async probeDim(): Promise<number> {
    return this.dim;
  }
}

/** Factory: config -> a ready embedder. */
export function getEmbedder(config: AppConfig): Embedder {
  switch (config.embedding.provider) {
    case "ollama":
      return new LocalEmbedder(config);
    case "openai":
      return new OpenAIEmbedder(config);
    case "mock":
      return new MockEmbedder(config);
    default:
      throw new Error(t("Неизвестный провайдер: {provider}", { provider: config.embedding.provider }));
  }
}

/**
 * Dimension of the selected provider.
 * For ollama/openai a real probe request with one short text is made: a cheap
 * way to learn dim and to check that the service is alive at all.
 */
export async function resolveDim(embedder: Embedder): Promise<number> {
  if (embedder.providerId === "mock") return embedder.dim;
  return (embedder as LocalEmbedder | OpenAIEmbedder).probeDim();
}

/** Split texts into batches with progress so the UI sees movement. */
export async function embedInBatches(
  embedder: Embedder,
  texts: string[],
  batchSize: number,
  onProgress?: (done: number, total: number) => void,
): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const vectors = await embedder.embed(batch);
    out.push(...vectors);
    onProgress?.(Math.min(i + batchSize, texts.length), texts.length);
  }
  return out;
}
