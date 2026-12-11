// =============================================================================
// lib/qdrant.ts - a thin Qdrant client over the REST API.
//
// Why a custom client instead of the official npm package:
//   1. Zero extra dependencies - fewer places where changes can break things.
//   2. Only six operations are used, and they are all visible here.
//   3. The Qdrant REST API has been stable for years (v1), so the risk is minimal.
//
// Why a point id is a UUID made from the chunk key:
//   Qdrant accepts either an unsigned integer or a UUID as an id. The stable
//   key string ("path|index|preview") is not a UUID, so its hash is turned
//   deterministically into the 8-4-4-4-12 UUID form. Determinism is the whole
//   point: an unchanged file yields the same ids, so re-indexing simply
//   overwrites the same points.
// =============================================================================

import crypto from "crypto";

/** Response of GET /collections/{name} - only the fields we need. */
export interface QdrantCollectionInfo {
  exists: boolean;
  /** Collection vector dimension (0/undefined when the collection is absent). */
  dim?: number;
  pointsCount?: number;
}

/** A point for upsert. */
export interface QdrantPoint {
  id: string;
  vector: number[];
  payload: Record<string, unknown>;
}

/** A raw point from scroll (for export): id, payload and, if requested, the vector. */
export interface QdrantRawPoint {
  id: string | number;
  vector?: number[] | Record<string, number[]>;
  payload?: Record<string, unknown>;
}

/** A search hit. */
export interface QdrantSearchResult {
  id: string;
  score: number;
  payload: Record<string, unknown>;
}

/** Turn a stable chunk key into a valid UUID. */
export function uuidFromKey(key: string): string {
  const hex = crypto.createHash("sha256").update(key, "utf-8").digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export class QdrantClient {
  constructor(
    private baseUrl: string,
    private apiKey: string,
  ) {}

  /** Shared fetch wrapper: timeout, auth and clear errors. */
  private async request<T>(
    method: "GET" | "PUT" | "POST" | "DELETE",
    path: string,
    body?: unknown,
  ): Promise<T> {
    const url = this.baseUrl.replace(/\/+$/, "") + path;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          // When a key is set, Qdrant expects the "api-key" header.
          ...(this.apiKey ? { "api-key": this.apiKey } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await res.text();
      if (!res.ok) {
        // Important: include the response body - Qdrant puts clear reasons there.
        throw new Error(`Qdrant ${method} ${path} -> HTTP ${res.status}: ${text.slice(0, 300)}`);
      }
      return (text ? JSON.parse(text) : {}) as T;
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error(`Qdrant не ответил за 60с (${url}). Проверь, что контейнер запущен: docker start qdrant`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Is Qdrant alive. Returns the version too - it is shown in the UI. */
  async ping(): Promise<{ version: string } | null> {
    try {
      const data = await this.request<{ version?: string }>("GET", "/");
      return { version: data.version ?? "?" };
    } catch {
      return null;
    }
  }

  /** Collection info: exists, dimension, point count. */
  async collectionInfo(name: string): Promise<QdrantCollectionInfo> {
    try {
      const data = await this.request<any>("GET", `/collections/${encodeURIComponent(name)}`);
      const params = data?.result?.config?.params;
      // Vectors come in two shapes: plain {size,distance} and named.
      const vectors = params?.vectors;
      const dim =
        typeof vectors === "object" && vectors !== null && "size" in vectors
          ? Number(vectors.size)
          : undefined;
      return {
        exists: true,
        dim,
        pointsCount: Number(data?.result?.points_count ?? 0),
      };
    } catch (err) {
      // 404 = the collection simply does not exist; normal on first run.
      if (err instanceof Error && err.message.includes("404")) {
        return { exists: false };
      }
      throw err;
    }
  }

  /** Create a collection for a specific vector dimension. */
  async createCollection(name: string, dim: number): Promise<void> {
    await this.request("PUT", `/collections/${encodeURIComponent(name)}`, {
      vectors: { size: dim, distance: "Cosine" },
    });
  }

  /** Delete a whole collection (used by the Recreate action only). */
  async deleteCollection(name: string): Promise<void> {
    await this.request("DELETE", `/collections/${encodeURIComponent(name)}`);
  }

  /** Upload points. wait=true so the data is stored when the request returns. */
  async upsertPoints(name: string, points: QdrantPoint[]): Promise<void> {
    if (!points.length) return;
    // Batches of 128 points: reasonable for both local and cloud APIs.
    const BATCH = 128;
    for (let i = 0; i < points.length; i += BATCH) {
      await this.request("PUT", `/collections/${encodeURIComponent(name)}/points?wait=true`, {
        points: points.slice(i, i + BATCH),
      });
    }
  }

  /**
   * Nearest-vector search.
   * sourcePaths restricts the search to the given source roots (UI filter / MCP tool).
   */
  async searchPoints(
    name: string,
    vector: number[],
    limit: number,
    sourcePaths?: string[],
  ): Promise<QdrantSearchResult[]> {
    const body: Record<string, unknown> = {
      vector,
      limit,
      with_payload: true,
    };
    if (sourcePaths?.length) {
      // Several paths = match at least one (the substring filter over the
      // config is built in app/api/search/route.ts).
      body.filter = {
        should: sourcePaths.map((source) => ({ key: "source", match: { value: source } })),
      };
    }
    const data = await this.request<any>(
      "POST",
      `/collections/${encodeURIComponent(name)}/points/search`,
      body,
    );
    return (data?.result ?? []).map((r: any) => ({
      id: String(r.id),
      score: Number(r.score),
      payload: r.payload ?? {},
    }));
  }

  /** Delete points by id - this clears chunks of changed or deleted files. */
  async deletePointsByIds(name: string, ids: string[]): Promise<void> {
    if (!ids.length) return;
    await this.request("POST", `/collections/${encodeURIComponent(name)}/points/delete`, {
      points: ids,
    });
  }

  /** Delete ALL points of a collection. An empty Qdrant filter matches everything. */
  async deleteAllPoints(name: string): Promise<void> {
    await this.request("POST", `/collections/${encodeURIComponent(name)}/points/delete`, {
      filter: {},
    });
  }

  /** Exact point count. */
  async countPoints(name: string): Promise<number | null> {
    try {
      const data = await this.request<any>(
        "POST",
        `/collections/${encodeURIComponent(name)}/points/count`,
        { exact: true },
      );
      return Number(data?.result?.count ?? 0);
    } catch {
      return null;
    }
  }

  /** One point of the collection (used to tell whose collection it is). */
  async samplePoint(name: string): Promise<QdrantRawPoint | null> {
    const data = await this.request<any>(
      "POST",
      `/collections/${encodeURIComponent(name)}/points/scroll`,
      { limit: 1, with_payload: true, with_vector: false },
    );
    return data?.result?.points?.[0] ?? null;
  }

  /** Names of all Qdrant collections (used by the export dialog). */
  async listCollections(): Promise<string[]> {
    const data = await this.request<any>("GET", "/collections");
    return (data?.result?.collections ?? []).map((c: any) => String(c.name));
  }

  /**
   * Page through ALL points of a collection (scroll) with a per-batch callback.
   * Used by export: at most one batch of raw Qdrant points is kept in memory.
   */
  async scrollAll(
    name: string,
    withVector: boolean,
    onBatch: (points: QdrantRawPoint[]) => Promise<void> | void,
  ): Promise<number> {
    let offset: string | number | null = null;
    let total = 0;
    do {
      const body: Record<string, unknown> = {
        limit: 256,
        with_payload: true,
        with_vector: withVector,
      };
      if (offset !== null) body.offset = offset;
      const data = await this.request<any>(
        "POST",
        `/collections/${encodeURIComponent(name)}/points/scroll`,
        body,
      );
      const points: QdrantRawPoint[] = data?.result?.points ?? [];
      await onBatch(points);
      total += points.length;
      offset = data?.result?.next_page_offset ?? null;
    } while (offset !== null);
    return total;
  }

  /** Does a payload field have an index (needed for full-text search). */
  async hasPayloadIndex(name: string, field: string): Promise<boolean> {
    const data = await this.request<any>("GET", `/collections/${encodeURIComponent(name)}`);
    return Boolean(data?.result?.payload_schema?.[field]);
  }

  /** Create a full-text index on a payload field (once per collection). */
  async createPayloadTextIndex(name: string, field: string): Promise<void> {
    await this.request("PUT", `/collections/${encodeURIComponent(name)}/index?wait=true`, {
      field_name: field,
      field_schema: { type: "text", tokenizer: "word", lowercase: true, min_token_len: 2 },
    });
  }

  /**
   * Find points where the text field contains a token (a Qdrant filter, no vector).
   * One token per request, so the result does not depend on how MatchText
   * treats a multi-word string (OR / AND).
   */
  async scrollByText(
    name: string,
    token: string,
    limit: number,
    sources?: string[],
  ): Promise<QdrantRawPoint[]> {
    const must: Record<string, unknown>[] = [{ key: "text", match: { text: token } }];
    const should = sources?.length
      ? sources.map((source) => ({ key: "source", match: { value: source } }))
      : null;
    const data = await this.request<any>(
      "POST",
      `/collections/${encodeURIComponent(name)}/points/scroll`,
      {
        limit,
        with_payload: true,
        with_vector: false,
        filter: should ? { must, should } : { must },
      },
    );
    return data?.result?.points ?? [];
  }
}
