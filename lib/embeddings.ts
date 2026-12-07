// =============================================================================
// lib/embeddings.ts — провайдеры эмбеддингов.
//
// Смысл слоя: индексатору всё равно, КТО считает векторы. Он общается
// с интерфейсом Embedder { dim, embed(texts) }. Сегодня это Ollama / OpenAI API /
// mock, завтра ты можешь довайбкодить любой другой — добавляется один кейс ниже.
//
// Три провайдера:
//   ollama («локальный сервер») — сначала нативный POST {base}/api/embed
//            (Ollama), при 404 пробуем OpenAI-совместимый {base}/v1/embeddings
//            (vLLM, LM Studio, llama.cpp и т.п.) -> {data:[{embedding}]}
//   openai («облачный API»)    — OpenAI-совместимый POST {base}/embeddings
//            (OpenAI, Voyage, Jina, Gemini compat, ...)
//   mock   — детерминированный вектор из sha256(текста), без сети.
//            Нужен, чтобы проверить ВЕСЬ пайплайн (чанкование, Qdrant, поиск),
//            не тратя ключей и не требуя локального сервера. Смысла в векторах нет.
// =============================================================================

import crypto from "crypto";
import { t } from "./i18n";
import { AppConfig } from "./types";

/** Единый интерфейс эмбеддера для индексатора и поиска. */
export interface Embedder {
  /** Идентификатор провайдера (пишем в мета коллекции). */
  readonly providerId: string;
  /** Название модели (пишем в мета коллекции — это и есть «отпечаток»). */
  readonly model: string;
  /** Размерность векторов. Определяется заранее, чтобы создать коллекцию нужного размера. */
  readonly dim: number;
  /** Посчитать векторы для пачки текстов. Порядок ответа = порядку входа. */
  embed(texts: string[]): Promise<number[][]>;
}

/** Общий helper: POST с таймаутом и понятной ошибкой. */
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
    // undici прячет настоящую причину в err.cause (ECONNREFUSED, ECONNRESET...).
    // Без этого пользователь видит бесполезное «fetch failed».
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

/** L2-нормализация вектора — одинаковая предобработка для всех провайдеров. */
function normalize(vec: number[]): number[] {
  let sum = 0;
  for (const v of vec) sum += v * v;
  const norm = Math.sqrt(sum) || 1;
  return vec.map((v) => v / norm);
}

/**
 * Провайдер «локальный сервер».
 * Понимает и Ollama (/api/embed), и любой OpenAI-совместимый сервер
 * (vLLM, LM Studio, llama.cpp): при 404 от /api/embed пробует /v1/embeddings.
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

  /** Разбор ответа OpenAI-совместимого /embeddings. */
  private static parseOpenAI(data: any, texts: string[]): number[][] {
    const items = data?.data;
    if (!Array.isArray(items) || items.length !== texts.length) {
      throw new Error(t("Сервер вернул неожиданный формат: {data}", { data: JSON.stringify(data).slice(0, 200) }));
    }
    // Некоторые API возвращают куски не по порядку — сортируем по index.
    items.sort((a: any, b: any) => (a.index ?? 0) - (b.index ?? 0));
    return items.map((it: any) => it.embedding as number[]);
  }

  async embed(texts: string[]): Promise<number[][]> {
    const { baseUrl, model } = this.config.embedding.ollama;
    const base = baseUrl.replace(/\/+$/, "");
    let vectors: number[][];

    try {
      // Нативный путь Ollama.
      const data = await postJson(`${base}/api/embed`, { model, input: texts });
      const emb = data?.embeddings;
      if (!Array.isArray(emb) || emb.length !== texts.length) {
        throw new Error(
          t("Ollama вернула неожиданный формат ответа: {data}", { data: JSON.stringify(data).slice(0, 200) }),
        );
      }
      vectors = emb;
    } catch (err) {
      // Не Ollama (vLLM / LM Studio / llama.cpp): /api/embed даёт 404.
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

/** Провайдер OpenAI-совместимого API. */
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
    // Некоторые API возвращают куски не по порядку — сортируем по index.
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

/** Тестовый провайдер: sha256(текст) -> псевдослучайный нормированный вектор. */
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
      // Детерминизм важен: один и тот же текст -> один и тот же вектор,
      // иначе инкрементальная индексация (и стабильные id) потеряют смысл.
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

/** Фабрика: конфиг -> готовый эмбеддер. */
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
 * Размерность выбранного провайдера.
 * Для ollama/openai делаем реальный пробный запрос на 1 короткий текст —
 * это дешёвый способ узнать dim и заодно проверить, что сервис вообще жив.
 */
export async function resolveDim(embedder: Embedder): Promise<number> {
  if (embedder.providerId === "mock") return embedder.dim;
  return (embedder as LocalEmbedder | OpenAIEmbedder).probeDim();
}

/** Нарезка текстов на батчи с прогрессом — чтобы UI видел движение. */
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
