// =============================================================================
// lib/config.ts - loading and saving the configuration.
//
// Why the config is a plain JSON file and not a database:
//   there is little data, it is edited from the UI, and the file can be
//   opened and fixed by hand without restarting the server.
//
// IMPORTANT about the API key:
//   GET /api/config always returns apiKey: "" plus an apiKeySet flag, so the
//   key does not travel over the network unnecessarily. On save:
//   apiKeyUpdate === undefined -> keep the key,
//   a string (even empty)     -> overwrite the key.
// =============================================================================

import { promises as fs } from "fs";
import {
  AppConfig,
  EmbeddingProviderId,
  OpenAISettings,
  SourceConfig,
} from "./types";
import { CONFIG_PATH, DATA_DIR } from "./paths";
import { setLang } from "./i18n";

/** Default language: a Russian system -> ru, anything else -> en (for now). */
function defaultLanguage(): "ru" | "en" {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith("ru")
      ? "ru"
      : "en";
  } catch {
    return "en";
  }
}

/** Default values, tuned for a typical local setup (Ollama + qwen3-embedding:4b). */
export function defaultConfig(): AppConfig {
  return {
    // First run: take the system language. After a change in the UI it is saved.
    language: defaultLanguage(),
    qdrant: {
      url: "http://localhost:6333",
      apiKey: "",
      collection: "rag_documents",
    },
    embedding: {
      provider: "ollama",
      ollama: {
        baseUrl: "http://localhost:11434",
        model: "qwen3-embedding:4b",
      },
      openai: {
        baseUrl: "https://api.openai.com/v1",
        apiKey: "",
        model: "text-embedding-3-small",
      },
      mock: { dim: 256 },
      savedConnections: [],
    },
    chunking: { size: 350, overlap: 35, unit: "tokens", mode: "window", minWords: 15, limitParagraphs: true },
    sources: [],
    // OpenCodeRAG cache folders (if the plugin is used): empty by default,
    // paths are set in the Settings tab.
    opencodeCleanup: {
      enabled: true,
      paths: [],
    },
    // Auto-indexing is off by default: it only does something when enabled
    // deliberately in the Sources tab.
    autoIndex: {
      enabled: false,
      debounceMs: 3000,
      schedule: { enabled: false, every: 1, unit: "hours" },
    },
    // Retrieval settings: apply to the Search tab and to MCP in opencode.
    retrieval: {
      limit: 6,
      minScore: 0.3,
      smartCutoff: { enabled: false, relativeRatio: 0.7, absoluteGap: 0.1 },
      hybrid: { mode: "off", weight: 0.6 },
    },
    // Indexing journal: the last 200 runs, no age-based cleanup
    // (the user decides whether to enable it).
    history: { maxEntries: 200, maxAgeValue: 0, maxAgeUnit: "days" },
    // Chunk export: Downloads by default, custom paths are remembered.
    exportSettings: { destination: "downloads", customPath: "", lastPath: "" },
    // Settings auto-backup stays off until enabled.
    backup: { enabled: false, every: 1, unit: "days", path: "" },
    // By default the AI sees all collections; the user closes the unwanted ones.
    collectionAccess: { disabled: [] },
  };
}

/** Safe config read: a missing or broken file yields the defaults. */
export async function loadConfig(): Promise<AppConfig> {
  try {
    const raw = await fs.readFile(CONFIG_PATH, "utf-8");
    const parsed = JSON.parse(raw) as Partial<AppConfig>;
    // Deep merge with the defaults, so an old config keeps working when new
    // fields are added in future versions, without migrations.
    const def = defaultConfig();
    const config: AppConfig = {
      language:
        parsed.language === "ru" || parsed.language === "en" || parsed.language === "zh"
          ? parsed.language
          : def.language,
      qdrant: { ...def.qdrant, ...parsed.qdrant },
      embedding: {
        ...def.embedding,
        ...parsed.embedding,
        ollama: { ...def.embedding.ollama, ...parsed.embedding?.ollama },
        openai: { ...def.embedding.openai, ...parsed.embedding?.openai },
        mock: { ...def.embedding.mock, ...parsed.embedding?.mock },
        savedConnections: Array.isArray(parsed.embedding?.savedConnections)
          ? parsed.embedding.savedConnections
          : [],
      },
      // Migration: an old config stored the size in CHARACTERS. An estimate of
      // ~3 characters per token converts it once (afterwards unit is "tokens").
      chunking:
        parsed.chunking && parsed.chunking.unit !== "tokens"
          ? {
              size: Math.max(50, Math.round((parsed.chunking.size ?? 1000) / 3)),
              overlap: Math.max(0, Math.round((parsed.chunking.overlap ?? 100) / 3)),
              unit: "tokens",
              mode: def.chunking.mode,
              minWords: def.chunking.minWords,
              limitParagraphs: def.chunking.limitParagraphs,
            }
          : { ...def.chunking, ...parsed.chunking },
      sources: Array.isArray(parsed.sources) ? parsed.sources : [],
      opencodeCleanup: {
        ...def.opencodeCleanup,
        ...parsed.opencodeCleanup,
        paths: Array.isArray(parsed.opencodeCleanup?.paths)
          ? parsed.opencodeCleanup.paths
          : def.opencodeCleanup.paths,
      },
      autoIndex: {
        ...def.autoIndex,
        ...parsed.autoIndex,
        schedule: { ...def.autoIndex.schedule, ...parsed.autoIndex?.schedule },
      },
      retrieval: {
        ...def.retrieval,
        ...parsed.retrieval,
        smartCutoff: { ...def.retrieval.smartCutoff, ...parsed.retrieval?.smartCutoff },
        hybrid: { ...def.retrieval.hybrid, ...parsed.retrieval?.hybrid },
      },
      history: { ...def.history, ...parsed.history },
      exportSettings: { ...def.exportSettings, ...parsed.exportSettings },
      backup: { ...def.backup, ...parsed.backup },
      collectionAccess: {
        ...def.collectionAccess,
        ...parsed.collectionAccess,
        disabled: Array.isArray(parsed.collectionAccess?.disabled)
          ? parsed.collectionAccess.disabled
          : def.collectionAccess.disabled,
      },
    };
    // The interface language lives in the config: set it for server messages.
    setLang(config.language);
    return config;
  } catch {
    // No config yet (first run): take the auto-detected language.
    const fallback = defaultConfig();
    setLang(fallback.language);
    return fallback;
  }
}

/** Atomic config write (tmp + rename, so a crash cannot leave a broken file). */
export async function saveConfig(config: AppConfig): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = CONFIG_PATH + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(config, null, 2), "utf-8");
  await fs.rename(tmp, CONFIG_PATH);
}

/**
 * Merge a patch from the UI into the existing config.
 * apiKeyUpdate === undefined keeps the key as it was.
 */
export function mergeConfig(
  current: AppConfig,
  patch: Partial<AppConfig> & { apiKeyUpdate?: string },
): AppConfig {
  const next: AppConfig = {
    ...current,
    ...patch,
    qdrant: { ...current.qdrant, ...patch.qdrant },
    embedding: {
      ...current.embedding,
      ...patch.embedding,
      ollama: {
        ...current.embedding.ollama,
        ...patch.embedding?.ollama,
      },
      openai: {
        ...current.embedding.openai,
        ...patch.embedding?.openai,
      },
      mock: { ...current.embedding.mock, ...patch.embedding?.mock },
      savedConnections: Array.isArray(patch.embedding?.savedConnections)
        ? patch.embedding.savedConnections
        : current.embedding.savedConnections,
    },
    chunking: { ...current.chunking, ...patch.chunking },
    sources: Array.isArray(patch.sources) ? patch.sources : current.sources,
    opencodeCleanup: {
      ...current.opencodeCleanup,
      ...patch.opencodeCleanup,
      paths: Array.isArray(patch.opencodeCleanup?.paths)
        ? patch.opencodeCleanup.paths
        : current.opencodeCleanup.paths,
    },
    autoIndex: {
      ...current.autoIndex,
      ...patch.autoIndex,
      schedule: { ...current.autoIndex.schedule, ...patch.autoIndex?.schedule },
    },
    retrieval: {
      ...current.retrieval,
      ...patch.retrieval,
      smartCutoff: { ...current.retrieval.smartCutoff, ...patch.retrieval?.smartCutoff },
      hybrid: { ...current.retrieval.hybrid, ...patch.retrieval?.hybrid },
    },
    history: { ...current.history, ...patch.history },
    exportSettings: { ...current.exportSettings, ...patch.exportSettings },
    backup: { ...current.backup, ...patch.backup },
    collectionAccess: {
      ...current.collectionAccess,
      ...patch.collectionAccess,
      disabled: Array.isArray(patch.collectionAccess?.disabled)
        ? patch.collectionAccess.disabled
        : current.collectionAccess.disabled,
    },
  };
  // Key handling: undefined = keep, a string = write.
  if (patch.apiKeyUpdate !== undefined) {
    next.embedding.openai.apiKey = patch.apiKeyUpdate;
  } else {
    // A masked patch (empty string) restores the previous key.
    if (patch.embedding?.openai && !patch.embedding.openai.apiKey) {
      next.embedding.openai.apiKey = current.embedding.openai.apiKey;
    }
  }
  return next;
}

/** Config as sent to the UI: the key is hidden, but an apiKeySet flag is present. */
export function maskConfig(config: AppConfig): AppConfig & { apiKeySet: boolean } {
  return {
    ...config,
    embedding: {
      ...config.embedding,
      openai: { ...config.embedding.openai, apiKey: "" },
    },
    apiKeySet: Boolean(config.embedding.openai.apiKey),
  };
}

/** Generate a short source id. */
export function newSourceId(): string {
  return "src_" + Math.random().toString(36).slice(2, 10);
}

/** Validate one source so junk from the UI never reaches the config. */
export function normalizeSource(raw: Partial<SourceConfig>): SourceConfig | null {
  if (!raw.path || typeof raw.path !== "string") return null;
  const exts = (raw.extensions ?? [])
    .map((e) => e.toLowerCase().trim())
    .filter((e) => e.startsWith("."));
  return {
    id: raw.id || newSourceId(),
    path: raw.path,
    extensions: exts.length ? exts : [".txt", ".md", ".json", ".jsonl", ".docx", ".pdf"],
    excludeDirPrefixes: (raw.excludeDirPrefixes ?? []).map((p) => p.toLowerCase()),
  };
}

/** Provider id -> human-readable label (for logs and the UI). */
export function providerLabel(id: EmbeddingProviderId): string {
  switch (id) {
    case "ollama":
      return "Локальный сервер (Ollama/vLLM)";
    case "openai":
      return "Облачный API";
    case "mock":
      return "Тестовый (без сети)";
  }
}

/** OpenAI provider settings, ready for use. */
export function openaiSettings(config: AppConfig): OpenAISettings {
  return config.embedding.openai;
}
