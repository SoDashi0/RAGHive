// =============================================================================
// lib/types.ts - all project data types in one place.
// Why: keeping types together makes further development easier -
// both the AI and a human can see which structure is responsible for what.
// =============================================================================

/** Available embedding providers. */
export type EmbeddingProviderId = "ollama" | "openai" | "mock";

/** Local server settings (embeddings are computed on this machine). */
export interface OllamaSettings {
  /** Base URL, usually http://localhost:11434 for Ollama */
  baseUrl: string;
  /** Embedding model, e.g. qwen3-embedding:4b */
  model: string;
}

/**
 * OpenAI-compatible API settings.
 * One provider covers almost every embedding service (OpenAI, Voyage,
 * Jina, Gemini compat mode, local LM Studio/vLLM): they all accept
 * POST {baseUrl}/embeddings.
 */
export interface OpenAISettings {
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** Test provider: deterministic vectors without network. Used to check the pipeline. */
export interface MockSettings {
  dim: number;
}

/**
 * Saved embedder connection: label + type + address + model.
 * The API key is NOT stored here (it is shared for the cloud provider), so
 * any number of "one url, different models" presets can be kept.
 */
export interface SavedConnection {
  id: string;
  /** Label shown to the user (e.g. "Ollama · qwen3-embedding:4b"). */
  name: string;
  /** Server type: local (Ollama/vLLM/...) or cloud API. */
  provider: EmbeddingProviderId;
  baseUrl: string;
  model: string;
}

/** One indexing source = one folder (or one file) picked in the UI. */
export interface SourceConfig {
  /** Unique source id (generated when added). */
  id: string;
  /** Absolute path to the folder or file. */
  path: string;
  /** What the path points to: a folder (default) or a single file. */
  kind?: "folder" | "file";
  /** Extensions to read (lowercase, with a dot). */
  extensions: string[];
  /**
   * Name prefixes of folders/files to skip while walking
   * (e.g. node_modules, .git, temp caches).
   */
  excludeDirPrefixes: string[];
}

/**
 * OpenCodeRAG cache cleanup settings.
 * The plugin keeps its own index over project files (.opencode\wiki and
 * .opencode\rag_db), separate from Qdrant. If it is not cleaned on a full
 * rebuild, the model in opencode may answer from "phantom" knowledge.
 */
export interface OpenCodeCleanupSettings {
  /** Whether the option is enabled at all (a switch in Settings). */
  enabled: boolean;
  /** Cache folders that may be deleted (wiki and rag_db by default). */
  paths: string[];
}

/**
 * Auto-indexing schedule: a timer "every N minutes/hours/days".
 * Cannot run together with the on-changes mode - the UI turns the other off.
 */
export interface ScheduleSettings {
  enabled: boolean;
  /** Number of intervals (N). */
  every: number;
  /** Interval unit. */
  unit: "minutes" | "hours" | "days";
}

/**
 * Auto-indexing settings: two mutually exclusive modes.
 *   enabled  - watch files and index after changes;
 *   schedule - index on a timer.
 * Runs while the application is running.
 */
export interface AutoIndexSettings {
  /** Whether change-watching is enabled (a switch in Sources). */
  enabled: boolean;
  /** Pause after the last file change before running, ms. */
  debounceMs: number;
  /** Schedule "every N minutes/hours/days". */
  schedule: ScheduleSettings;
}

/**
 * Smart cutoff: drop chunks clearly weaker than the best result.
 * Works on top of the regular minScore threshold.
 */
export interface SmartCutoffSettings {
  enabled: boolean;
  /** Chunks below this share of the best score are dropped (0..1). */
  relativeRatio: number;
  /** And chunks lagging behind the best by more than this score amount (0..1). */
  absoluteGap: number;
}

/**
 * Hybrid search: meaning (vectors) + exact words (BM25).
 *   off - meaning only;
 *   a   - fast: re-rank already found chunks by words;
 *   b   - better: plus full-text search over the whole Qdrant collection.
 */
export interface HybridSettings {
  mode: "off" | "a" | "b";
  /** Balance: 1 = meaning only, 0 = words only (0.6 by default). */
  weight: number;
}

/**
 * Search retrieval settings. Apply to the Search tab and to the rag_search
 * MCP tool in opencode: whatever fails the cutoff never reaches the model.
 */
export interface RetrievalSettings {
  /** Maximum chunks in the result (1..100). */
  limit: number;
  /** Absolute minimum cosine score (0..1), 0.3 by default. */
  minScore: number;
  smartCutoff: SmartCutoffSettings;
  hybrid: HybridSettings;
}

/**
 * Indexing journal settings (data/history.json).
 * maxEntries = 0 -> no count limit, maxAgeValue = 0 -> no age-based cleanup.
 */
export interface HistorySettings {
  /** How many recent runs to keep at most (0 = no limit). */
  maxEntries: number;
  /** Cleanup: delete entries older than this (0 = never). */
  maxAgeValue: number;
  /** Unit for maxAgeValue. */
  maxAgeUnit: "hours" | "days";
}

/**
 * Chunk export settings (a button in Indexing).
 * The last choice is remembered so it need not be set again.
 */
export interface ExportSettings {
  /** Where to save: Downloads, a permanent folder or a one-off path. */
  destination: "downloads" | "custom" | "path";
  /** Permanent folder for the "my folder" option. */
  customPath: string;
  /** Last one-off path for the "specify path" option. */
  lastPath: string;
}

/** One journal entry: the outcome of a finished indexing run. */
export interface HistoryEntry {
  id: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  /** incremental = a normal run, full = a full rebuild, auto = started by the watcher, schedule = by timer. */
  mode: "incremental" | "full" | "auto" | "schedule";
  status: "done" | "error" | "cancelled";
  filesTotal: number;
  filesSkipped: number;
  filesUpdated: number;
  filesDeleted: number;
  chunksAdded: number;
  /** Per-file errors (indexing survived them). */
  errors: { file: string; message: string }[];
  /** The error that failed the whole run (if any). */
  fatalError?: string;
}

/**
 * Scheduled auto-backup of the settings file (data/config.json).
 * Copies go to the chosen folder as raghive-settings-<date>.json.
 */
export interface BackupSettings {
  enabled: boolean;
  /** How often to save a copy. */
  every: number;
  unit: "hours" | "days";
  /** Folder for the copies. */
  path: string;
}

/** The whole application configuration. Stored in data/config.json. */
export interface AppConfig {
  /** Interface language (client and server messages). */
  language: "ru" | "en" | "zh";
  qdrant: {
    url: string;
    apiKey: string;
    collection: string;
  };
  embedding: {
    provider: EmbeddingProviderId;
    ollama: OllamaSettings;
    openai: OpenAISettings;
    mock: MockSettings;
    /** Saved connections (the list in the Embedder tab). */
    savedConnections: SavedConnection[];
  };
  chunking: {
    /** Chunk size in TOKENS (estimated from the text). Also the maximum for paragraphs. */
    size: number;
    /** Chunk overlap in tokens (0 = no overlap). */
    overlap: number;
    /** Unit. "tokens" is the current format (older configs migrate on load). */
    unit: "tokens";
    /** Chunking mode: an even window or by paragraphs. */
    mode: "window" | "paragraphs";
    /** Paragraphs: minimum words per paragraph (smaller merges into the next). */
    minWords: number;
    /** Paragraphs: whether to cap a huge paragraph by the chunk size. */
    limitParagraphs: boolean;
  };
  sources: SourceConfig[];
  /** OpenCodeRAG cache cleanup on a full rebuild. */
  opencodeCleanup: OpenCodeCleanupSettings;
  /** Auto-indexing on changes in source folders. */
  autoIndex: AutoIndexSettings;
  /** Retrieval threshold and limits (affect opencode via MCP). */
  retrieval: RetrievalSettings;
  /** Indexing run journal: retention limits and cleanup. */
  history: HistorySettings;
  /** Where chunk exports are saved. */
  exportSettings: ExportSettings;
  /** Auto-backup of the settings file. */
  backup: BackupSettings;
  /**
   * AI (opencode) access to Qdrant collections.
   * An empty list means all collections are available.
   */
  collectionAccess: {
    /** Names of collections closed to AI. This is NOT deletion. */
    disabled: string[];
  };
}

/** One piece of text ready for embedding and upload to Qdrant. */
export interface Chunk {
  /** Stable key: "relative_path|index|preview". */
  key: string;
  /** UUID form of the key - the point id Qdrant requires. */
  uuid: string;
  /** Chunk index inside the file. */
  index: number;
  /** Chunk text. */
  text: string;
}

/** One manifest record per file - the basis of incremental indexing. */
export interface ManifestEntry {
  /** sha256 of the file contents: unchanged means skip. */
  hash: string;
  /** Point ids this file put into Qdrant (for removal on change/delete). */
  ids: string[];
  /** How many chunks were produced. */
  chunks: number;
  /** ISO time of the last indexing. */
  indexedAt: string;
}

/** Manifest = a snapshot of "which file was indexed when". */
export interface Manifest {
  files: Record<string, ManifestEntry>;
}

/** Collection metadata (removes the "fingerprint mismatch" problem). */
export interface CollectionMeta {
  provider: EmbeddingProviderId;
  model: string;
  dim: number;
  createdAt: string;
  lastFullRebuild?: string;
}

/** A file found while walking a source. */
export interface FoundFile {
  /** Absolute path. */
  abs: string;
  /** Path relative to the source root (forward slashes inside). */
  rel: string;
  /** Size in bytes. */
  size: number;
}

/** Final indexing report - goes to the UI and the log. */
export interface IndexReport {
  filesTotal: number;
  filesSkipped: number;
  filesUpdated: number;
  filesDeleted: number;
  chunksAdded: number;
  errors: { file: string; message: string }[];
  durationMs: number;
  fullRebuild: boolean;
  /** OpenCodeRAG cleanup result (null = cleanup not run). */
  opencodeCleanup: {
    removed: string[];
    absent: string[];
    failed: { path: string; message: string }[];
  } | null;
}
