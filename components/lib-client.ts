// =============================================================================
// components/lib-client.ts — общие помощники для клиентской части.
// Один fetchJson вместо копипасты try/catch в каждой вкладке,
// плюс типы, которые зеркалят ответы API (см. app/api/*).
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

/** Ответ GET /api/config (ключ маскируется, есть флаг apiKeySet). */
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
  /** Язык интерфейса (хранится в конфиге). */
  language: "ru" | "en" | "zh";
}

/** Ответ GET /api/health. */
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
  /** Запущен ли opencode (бейдж в шапке). */
  opencode?: { running: boolean };
}

/** Ответ GET /api/index/status. */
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

/** Ответ GET /api/search. */
export interface SearchResponse {
  query: string;
  /** Коллекция, в которой реально искали. */
  collection: string;
  dim: number;
  /** Какой гибридный режим применился. */
  hybrid: "off" | "a" | "b";
  /** Лучший вес среди кандидатов (до отсечки) — видно, насколько запрос вообще попал. */
  maxScore: number;
  /** Лучший словесный вес (0..1) в гибридном режиме. */
  maxLexical: number;
  /** Эффективная отсечка, которая применилась к выдаче. */
  cutoff: number;
  /** Сколько кандидатов отсеялось. */
  dropped: number;
  /** Заметка сервера (например, что полнотекстовый поиск недоступен). */
  note?: string;
  results: {
    /** Итоговый вес (по нему сортировка и отсечка). */
    score: number;
    /** Чистый смысловой вес (косинус). */
    denseScore: number;
    /** Словесный вес (BM25, нормализованный 0..1). */
    lexicalScore: number;
    text: string;
    source: string;
    relPath: string;
    chunkIndex: number;
    indexedAt: string;
  }[];
}

/** Ответ POST /api/embeddings/models. */
export interface ModelsResponse {
  models: string[];
  via: "ollama" | "openai" | "mock" | null;
  error?: string;
}

/** Ответ GET /api/collection. */
export interface CollectionResponse {
  collection: string;
  exists: boolean;
  dim?: number;
  pointsCount?: number;
  meta: { provider: string; model: string; dim: number; createdAt: string } | null;
}

/** Одна папка кэша OpenCodeRAG (ответ GET /api/opencode-cleanup). */
export interface CleanupTarget {
  path: string;
  exists: boolean;
  files: number;
  bytes: number;
  error?: string;
}

/** Ответ GET /api/opencode-cleanup. */
export interface CleanupResponse {
  enabled: boolean;
  targets: CleanupTarget[];
}

/** Одна запись журнала индексаций (зеркало lib/types.ts HistoryEntry). */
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

/** Ответ GET /api/history. */
export interface HistoryResponse {
  /** Полный путь к файлу журнала (его можно забрать руками). */
  path: string;
  settings: { maxEntries: number; maxAgeValue: number; maxAgeUnit: "hours" | "days" };
  entries: HistoryEntry[];
}

/** Ответ GET /api/collections (список коллекций Qdrant для экспорта). */
export interface CollectionsResponse {
  collections: {
    name: string;
    pointsCount: number;
    dim?: number;
    /** Это коллекция из конфига (в неё пишет индексация). */
    active?: boolean;
    /** Доступ ИИ (opencode) к коллекции; это не удаление. */
    enabledForAi?: boolean;
    /** Можно ли удалить: только «наши» коллекции. */
    deletable?: boolean;
    /** true = «наша» определена ПРИБЛИЗИТЕЛЬНО по структуре payload. */
    guessed?: boolean;
  }[];
}

/** Ответ GET /api/export (путь загрузок + запомненный выбор). */
export interface ExportInfoResponse {
  downloadsDir: string;
  settings: {
    destination: "downloads" | "custom" | "path";
    customPath: string;
    lastPath: string;
  };
}

/** Ответ POST /api/export. */
export interface ExportResponse {
  destinationDir: string;
  files: { collection: string; file: string; chunks: number; bytes: number }[];
}
