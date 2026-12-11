// =============================================================================
// lib/config.ts — загрузка и сохранение конфигурации.
//
// Почему конфиг — просто JSON-файл, а не БД:
//   данных мало, менять их нужно из UI, и ты должна уметь открыть
//   файл руками и поправить значение без перезапуска сервера.
//
// ВАЖНО про API-ключ:
//   GET /api/config всегда возвращает apiKey: "" и флаг apiKeySet,
//   чтобы ключ не гулял по сети лишний раз. При сохранении:
//   поле apiKeyUpdate === undefined -> ключ не трогаем,
//   строка (в том числе пустая) -> ключ перезаписывается.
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

/** Язык по умолчанию: русская система -> ru, любая другая -> en (пока). */
function defaultLanguage(): "ru" | "en" {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().startsWith("ru")
      ? "ru"
      : "en";
  } catch {
    return "en";
  }
}

/** Значения по умолчанию. Подобраны под твой текущий сетап (Ollama + qwen3-embedding:4b). */
export function defaultConfig(): AppConfig {
  return {
    // Первый запуск: берём язык системы. После смены в UI он сохраняется в конфиг.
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
    // Папки кэша OpenCodeRAG (если плагин используется): по умолчанию пусто,
    // пути задаются во вкладке «Настройки».
    opencodeCleanup: {
      enabled: true,
      paths: [],
    },
    // По умолчанию автоиндексация выключена: она заметна только когда её
    // осознанно включат на вкладке «Авто».
    autoIndex: {
      enabled: false,
      debounceMs: 3000,
      schedule: { enabled: false, every: 1, unit: "hours" },
    },
    // Настройки выдачи: действуют и на вкладку «Поиск», и на MCP в opencode.
    retrieval: {
      limit: 6,
      minScore: 0.3,
      smartCutoff: { enabled: false, relativeRatio: 0.7, absoluteGap: 0.1 },
      hybrid: { mode: "off", weight: 0.6 },
    },
    // Журнал индексаций: 200 последних прогонов, по возрасту не чистим
    // (пользователь сам решает, ввести ли самоочистку).
    history: { maxEntries: 200, maxAgeValue: 0, maxAgeUnit: "days" },
    // Экспорт чанков: по умолчанию в загрузки, свои пути запоминаются.
    exportSettings: { destination: "downloads", customPath: "", lastPath: "" },
    // Авто-бэкап настроек выключен, пока его не включат.
    backup: { enabled: false, every: 1, unit: "days", path: "" },
    // По умолчанию ИИ видит все коллекции; пользователь сам закрывает лишние.
    collectionAccess: { disabled: [] },
  };
}

/** Безопасное чтение конфига: если файла нет или он битый — отдаём дефолт. */
export async function loadConfig(): Promise<AppConfig> {
  try {
    const raw = await fs.readFile(CONFIG_PATH, "utf-8");
    const parsed = JSON.parse(raw) as Partial<AppConfig>;
    // Глубокое слияние с дефолтом: чтобы при добавлении новых полей
    // в будущих версиях старый конфиг продолжал работать без миграций.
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
      // Миграция: старый конфиг хранил размер в СИМВОЛАХ. Оценка ~3 символа на
      // токен переводит его в токены один раз (потом стоит unit: "tokens").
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
    // Язык интерфейса живёт в конфиге: выставляем его для серверных сообщений.
    setLang(config.language);
    return config;
  } catch {
    // Конфига ещё нет (первый запуск): язык берём из автоопределения.
    const fallback = defaultConfig();
    setLang(fallback.language);
    return fallback;
  }
}

/** Атомарная запись конфига (tmp + rename, чтобы не остаться с битым файлом при сбое). */
export async function saveConfig(config: AppConfig): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = CONFIG_PATH + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(config, null, 2), "utf-8");
  await fs.rename(tmp, CONFIG_PATH);
}

/**
 * Слияние присланной из UI части с существующим конфигом.
 * openai.apiKeyUpdate === undefined -> ключ сохраняем как был.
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
  // Обработка ключа: undefined = «не трогать», строка = «записать».
  if (patch.apiKeyUpdate !== undefined) {
    next.embedding.openai.apiKey = patch.apiKeyUpdate;
  } else {
    // Если патч пришёл с masked-версией (пустая строка) — восстанавливаем старый ключ.
    if (patch.embedding?.openai && !patch.embedding.openai.apiKey) {
      next.embedding.openai.apiKey = current.embedding.openai.apiKey;
    }
  }
  return next;
}

/** Версия конфига для отдачи в UI: ключ скрыт, но флаг «ключ задан» есть. */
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

/** Генерация короткого id источника. */
export function newSourceId(): string {
  return "src_" + Math.random().toString(36).slice(2, 10);
}

/** Валидация одного источника (чтобы мусор из UI не попал в конфиг). */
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

/** Тип провайдера -> человекочитаемое название (для логов и UI). */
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

/** Проверка настроек OpenAI-провайдера перед работой. */
export function openaiSettings(config: AppConfig): OpenAISettings {
  return config.embedding.openai;
}
