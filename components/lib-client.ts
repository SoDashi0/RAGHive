// =============================================================================
// components/lib-client.ts - shared helpers for the client side.
// One fetchJson instead of copy-pasted try/catch in every tab,
// plus types mirroring the API responses (see app/api/*).
// =============================================================================

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return data as T;
}

/** GET /api/config response (the key is masked, apiKeySet flag present). */
export interface ConfigResponse {
  qdrant: { url: string; apiKey: string; collection: string };
  embedding: {
    provider: "ollama" | "openai" | "mock";
    ollama: { baseUrl: string; model: string };
    openai: { baseUrl: string; apiKey: string; model: string };
    mock: { dim: number };
    savedConnections: {
      id: string;
      name: string;
      provider: "ollama" | "openai" | "mock";
      baseUrl: string;
      model: string;
    }[];
  };
  chunking: {
    size: number;
    overlap: number;
    unit: "tokens";
    mode: "window" | "paragraphs";
    minWords: number;
    limitParagraphs: boolean;
  };
  sources: {
    id: string;
    path: string;
    kind?: "folder" | "file";
    extensions: string[];
    excludeDirPrefixes: string[];
  }[];
  opencodeCleanup: { enabled: boolean; paths: string[] };
  autoIndex: {
    enabled: boolean;
    debounceMs: number;
    schedule: { enabled: boolean; every: number; unit: "minutes" | "hours" | "days" };
  };
  retrieval: {
    limit: number;
    minScore: number;
    smartCutoff: { enabled: boolean; relativeRatio: number; absoluteGap: number };
    hybrid: { mode: "off" | "a" | "b"; weight: number };
  };
  history: { maxEntries: number; maxAgeValue: number; maxAgeUnit: "hours" | "days" };
  exportSettings: {
    destination: "downloads" | "custom" | "path";
    customPath: string;
    lastPath: string;
  };
  backup: { enabled: boolean; every: number; unit: "hours" | "days"; path: string };
  apiKeySet: boolean;
  /** Interface language (stored in the config). */
  language: "ru" | "en" | "zh";
}

/** GET /api/health response. */
export interface HealthResponse {
  ok: boolean;
  qdrant: { ok: boolean; version?: string; url: string };
  embedding: { provider: string; ok?: boolean; error?: string; models?: string[] };
  collection: {
    exists?: boolean;
    dim?: number;
    pointsCount?: number;
    error?: string;
    meta?: { provider: string; model: string; dim: number; createdAt: string } | null;
  };
  /** Whether opencode is running (badge in the header). */
  opencode?: { running: boolean };
}

/** GET /api/index/status response. */
export interface StatusResponse {
  status: "idle" | "running" | "done" | "error" | "cancelled";
  phase: string;
  current: string;
  filesDone: number;
  filesTotal: number;
  chunksIndexed: number;
  log: string[];
  report: {
    filesTotal: number;
    filesSkipped: number;
    filesUpdated: number;
    filesDeleted: number;
    chunksAdded: number;
    errors: { file: string; message: string }[];
    durationMs: number;
    fullRebuild: boolean;
    opencodeCleanup: {
      removed: string[];
      absent: string[];
      failed: { path: string; message: string }[];
    } | null;
  } | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

/** GET /api/search response. */
export interface SearchResponse {
  query: string;
  /** The collection actually searched. */
  collection: string;
  dim: number;
  /** The hybrid mode that was applied. */
  hybrid: "off" | "a" | "b";
  /** Best weight among candidates (before the cutoff) - shows how well the query matched at all. */
  maxScore: number;
  /** Best word weight (0..1) in hybrid mode. */
  maxLexical: number;
  /** Effective cutoff applied to the results. */
  cutoff: number;
  /** How many candidates were dropped. */
  dropped: number;
  /** Server note (e.g. full-text search unavailable). */
  note?: string;
  results: {
    /** Final weight (used for sorting and the cutoff). */
    score: number;
    /** Pure semantic weight (cosine). */
    denseScore: number;
    /** Word weight (BM25, normalized 0..1). */
    lexicalScore: number;
    text: string;
    source: string;
    relPath: string;
    chunkIndex: number;
    indexedAt: string;
  }[];
}

/** POST /api/embeddings/models response. */
export interface ModelsResponse {
  models: string[];
  via: "ollama" | "openai" | "mock" | null;
  error?: string;
}

/** GET /api/collection response. */
export interface CollectionResponse {
  collection: string;
  exists: boolean;
  dim?: number;
  pointsCount?: number;
  meta: { provider: string; model: string; dim: number; createdAt: string } | null;
}

/** One OpenCodeRAG cache folder (GET /api/opencode-cleanup). */
export interface CleanupTarget {
  path: string;
  exists: boolean;
  files: number;
  bytes: number;
  error?: string;
}

/** GET /api/opencode-cleanup response. */
export interface CleanupResponse {
  enabled: boolean;
  targets: CleanupTarget[];
}

/** One indexing journal entry (a mirror of HistoryEntry in lib/types.ts). */
export interface HistoryEntry {
  id: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  mode: "incremental" | "full" | "auto" | "schedule";
  status: "done" | "error" | "cancelled";
  filesTotal: number;
  filesSkipped: number;
  filesUpdated: number;
  filesDeleted: number;
  chunksAdded: number;
  errors: { file: string; message: string }[];
  fatalError?: string;
}

/** GET /api/history response. */
export interface HistoryResponse {
  /** Full path to the journal file (can be taken by hand). */
  path: string;
  settings: { maxEntries: number; maxAgeValue: number; maxAgeUnit: "hours" | "days" };
  entries: HistoryEntry[];
}

/** GET /api/collections response (Qdrant collections for export). */
export interface CollectionsResponse {
  collections: {
    name: string;
    pointsCount: number;
    dim?: number;
    /** The collection from the config (indexing writes into it). */
    active?: boolean;
    /** AI (opencode) access to the collection; not deletion. */
    enabledForAi?: boolean;
    /** Whether it can be deleted: our collections only. */
    deletable?: boolean;
    /** true = "ours" was determined APPROXIMATELY from the payload structure. */
    guessed?: boolean;
  }[];
}

/** GET /api/export response (Downloads path + remembered choice). */
export interface ExportInfoResponse {
  downloadsDir: string;
  settings: {
    destination: "downloads" | "custom" | "path";
    customPath: string;
    lastPath: string;
  };
}

/** POST /api/export response. */
export interface ExportResponse {
  destinationDir: string;
  files: { collection: string; file: string; chunks: number; bytes: number }[];
}
