// =============================================================================
// lib/types.ts — все типы данных проекта в одном месте.
// Почему так: когда типы собраны вместе, довайбкодить проще —
// ИИ (и ты) сразу видит, какая структура за что отвечает.
// =============================================================================

/** Доступные провайдеры эмбеддингов. */
export type EmbeddingProviderId = "ollama" | "openai" | "mock";

/** Настройки локального Ollama (эмбеддинги считаются на твоей машине). */
export interface OllamaSettings {
  /** Базовый URL Ollama, обычно http://localhost:11434 */
  baseUrl: string;
  /** Модель эмбеддингов, например qwen3-embedding:4b */
  model: string;
}

/**
 * Настройки OpenAI-совместимого API.
 * Почему один провайдер на всё: почти все сервисы эмбеддингов
 * (OpenAI, Voyage, Jina, Gemini в compat-режиме, локальные LM Studio/vLLM)
 * поддерживают один и тот же формат POST {baseUrl}/embeddings.
 */
export interface OpenAISettings {
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** Тестовый провайдер: детерминированные векторы без сети. Нужен для проверки пайплайна. */
export interface MockSettings {
  dim: number;
}

/**
 * Сохранённое подключение эмбеддера: подпись + тип + адрес + модель.
 * Ключ API здесь НЕ хранится (он один общий у облачного провайдера),
 * зато можно держать сколько угодно «одна url, разные модели».
 */
export interface SavedConnection {
  id: string;
  /** Подпись, которую видит пользователь (например «Ollama · qwen3-embedding:4b»). */
  name: string;
  /** Тип сервера: локальный (ollama/vLLM/...) или облачный API. */
  provider: EmbeddingProviderId;
  baseUrl: string;
  model: string;
}

/** Один источник индексации = одна папка (или один файл), которую ты выбрала в UI. */
export interface SourceConfig {
  /** Уникальный id источника (генерируем при добавлении). */
  id: string;
  /** Абсолютный путь к папке или файлу. */
  path: string;
  /** Что лежит по пути: папка (по умолчанию) или один конкретный файл. */
  kind?: "folder" | "file";
  /** Какие расширения читаем (в нижнем регистре, с точкой). */
  extensions: string[];
  /**
   * Префиксы имён папок/файлов, которые пропускаем при обходе
   * (например, node_modules, .git, временные кэши).
   */
  excludeDirPrefixes: string[];
}

/**
 * Настройки чистки кэша OpenCodeRAG.
 * Плагин OpenCodeRAG держит собственный индекс по файлам проекта (.opencode\wiki
 * и .opencode\rag_db) — он живёт ОТДЕЛЬНО от Qdrant. Если его не почистить при
 * полной пересборке, модель в opencode может отвечать по «фантомным» знаниям.
 */
export interface OpenCodeCleanupSettings {
  /** Включена ли опция вообще (выключатель во вкладке «Настройки»). */
  enabled: boolean;
  /** Папки кэша, которые можно удалять (по умолчанию wiki и rag_db). */
  paths: string[];
}

/**
 * Расписание автоиндексации: запуск по таймеру «каждые N минут/часов/дней».
 * Не может работать одновременно с режимом «по изменениям» — UI гасит второй.
 */
export interface ScheduleSettings {
  enabled: boolean;
  /** Число интервалов (N). */
  every: number;
  /** Единица интервала. */
  unit: "minutes" | "hours" | "days";
}

/**
 * Настройки автоиндексации: два взаимоисключающих режима.
 *   enabled  — следить за файлами и индексировать после изменений;
 *   schedule — индексировать по расписанию.
 * Работает, пока запущено приложение.
 */
export interface AutoIndexSettings {
  /** Включено ли авто-слежение по изменениям (тумблер на вкладке «Авто»). */
  enabled: boolean;
  /** Пауза после последнего изменения файла перед запуском, мс. */
  debounceMs: number;
  /** Расписание «каждые N минут/часов/дней». */
  schedule: ScheduleSettings;
}

/**
 * Умная отсечка: отбрасываем куски, которые заметно слабее лучшего результата.
 * Работает поверх обычного порога minScore.
 */
export interface SmartCutoffSettings {
  enabled: boolean;
  /** Куски ниже этой доли от лучшего score отбрасываются (0..1). */
  relativeRatio: number;
  /** И куски, отставшие от лучшего больше чем на эту величину score (0..1). */
  absoluteGap: number;
}

/**
 * Гибридный поиск: смысл (векторы) + точные слова (BM25).
 *   off - только смысл;
 *   a   - быстро: переранжировать уже найденные куски по словам;
 *   b   - качественнее: плюс полнотекстовый поиск по всей коллекции в Qdrant.
 */
export interface HybridSettings {
  mode: "off" | "a" | "b";
  /** Баланс: 1 = только смысл, 0 = только слова (по умолчанию 0.6). */
  weight: number;
}

/**
 * Настройки выдачи поиска. Действуют и на вкладку «Поиск», и на MCP-инструмент
 * rag_search в opencode: что не прошло отсечку, в модель не попадёт.
 */
export interface RetrievalSettings {
  /** Максимум кусков в выдаче (1..100). */
  limit: number;
  /** Абсолютный минимум cosine-score (0..1), по умолчанию 0.3. */
  minScore: number;
  smartCutoff: SmartCutoffSettings;
  hybrid: HybridSettings;
}

/**
 * Настройки журнала индексаций (data/history.json).
 * maxEntries = 0 -> без ограничения по количеству,
 * maxAgeValue = 0 -> без самоочистки по возрасту.
 */
export interface HistorySettings {
  /** Сколько последних прогонов хранить максимум (0 = без ограничения). */
  maxEntries: number;
  /** Самоочистка: удалять записи старше этого значения (0 = не чистить). */
  maxAgeValue: number;
  /** Единица для maxAgeValue. */
  maxAgeUnit: "hours" | "days";
}

/**
 * Настройки экспорта чанков (кнопка в «Индексации»).
 * Запоминается последний выбор, чтобы не настраивать заново каждый раз.
 */
export interface ExportSettings {
  /** Куда сохранять: загрузки, постоянная своя папка или разовый путь. */
  destination: "downloads" | "custom" | "path";
  /** Постоянная папка для варианта «в свою папку». */
  customPath: string;
  /** Последний разовый путь для варианта «указать путь». */
  lastPath: string;
}

/** Одна запись журнала: итог завершённого прогона индексации. */
export interface HistoryEntry {
  id: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  /** incremental = обычный запуск, full = полная пересборка, auto = запуск вотчером, schedule = по расписанию. */
  mode: "incremental" | "full" | "auto" | "schedule";
  status: "done" | "error" | "cancelled";
  filesTotal: number;
  filesSkipped: number;
  filesUpdated: number;
  filesDeleted: number;
  chunksAdded: number;
  /** Ошибки по отдельным файлам (индексация их пережила). */
  errors: { file: string; message: string }[];
  /** Ошибка, из-за которой прогон упал целиком (если была). */
  fatalError?: string;
}

/**
 * Авто-бэкап файла настроек (data/config.json) по расписанию.
 * Копии кладутся в выбранную папку с именем raghive-settings-<дата>.json.
 */
export interface BackupSettings {
  enabled: boolean;
  /** Как часто сохранять копию. */
  every: number;
  unit: "hours" | "days";
  /** Папка для копий. */
  path: string;
}

/** Вся конфигурация приложения. Хранится в data/config.json. */
export interface AppConfig {
  /** Язык интерфейса (и клиента, и серверных сообщений). */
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
    /** Сохранённые подключения (список в «Эмбеддере»). */
    savedConnections: SavedConnection[];
  };
  chunking: {
    /** Размер куска в ТОКЕНАХ (оценка по тексту). Максимум и для абзацев. */
    size: number;
    /** Перекрытие кусков в токенах (0 = без нахлёста). */
    overlap: number;
    /** Единица измерения. "tokens" — текущий формат (старые конфиги мигрируют при загрузке). */
    unit: "tokens";
    /** Режим нарезки: равномерное окно или по абзацам. */
    mode: "window" | "paragraphs";
    /** Абзацы: минимум слов в абзаце (меньше — клеится со следующим). */
    minWords: number;
    /** Абзацы: ограничивать ли огромный абзац размером куска. */
    limitParagraphs: boolean;
  };
  sources: SourceConfig[];
  /** Чистка кэша OpenCodeRAG при полной пересборке. */
  opencodeCleanup: OpenCodeCleanupSettings;
  /** Автоиндексация по изменениям в папках-источниках. */
  autoIndex: AutoIndexSettings;
  /** Порог и лимиты выдачи поиска (влияют на opencode через MCP). */
  retrieval: RetrievalSettings;
  /** Журнал прогонов индексации: лимиты хранения и самоочистка. */
  history: HistorySettings;
  /** Куда сохраняется экспорт чанков. */
  exportSettings: ExportSettings;
  /** Авто-бэкап файла настроек. */
  backup: BackupSettings;
  /**
   * Доступ ИИ (opencode) к коллекциям Qdrant.
   * Пустой список = все коллекции доступны.
   */
  collectionAccess: {
    /** Имена коллекций, закрытых для ИИ. Это НЕ удаление. */
    disabled: string[];
  };
}

/** Одна порция текста, готовая к эмбеддингу и загрузке в Qdrant. */
export interface Chunk {
  /** Стабильный ключ: "относительный_путь|индекс|превью" (идея из convert.py). */
  key: string;
  /** UUID-форма ключа — именно её Qdrant требует как id точки. */
  uuid: string;
  /** Индекс куска внутри файла. */
  index: number;
  /** Текст куска. */
  text: string;
}

/** Запись манифеста по одному файлу — основа инкрементальной индексации. */
export interface ManifestEntry {
  /** sha256 содержимого файла: если не изменился — файл пропускаем. */
  hash: string;
  /** id точек, которые этот файл положил в Qdrant (для удаления при изменении/удалении). */
  ids: string[];
  /** Сколько кусков получилось. */
  chunks: number;
  /** ISO-время последней индексации. */
  indexedAt: string;
}

/** Манифест = снимок состояния «какой файл когда индексировался». */
export interface Manifest {
  files: Record<string, ManifestEntry>;
}

/** Мета-информация о коллекции (снимаем проблему «fingerprint mismatch»). */
export interface CollectionMeta {
  provider: EmbeddingProviderId;
  model: string;
  dim: number;
  createdAt: string;
  lastFullRebuild?: string;
}

/** Файл, найденный при обходе источника. */
export interface FoundFile {
  /** Абсолютный путь. */
  abs: string;
  /** Путь относительно корня источника (внутри — только прямые слеши). */
  rel: string;
  /** Размер в байтах. */
  size: number;
}

/** Итоговый отчёт об индексации — попадает в UI и в лог. */
export interface IndexReport {
  filesTotal: number;
  filesSkipped: number;
  filesUpdated: number;
  filesDeleted: number;
  chunksAdded: number;
  errors: { file: string; message: string }[];
  durationMs: number;
  fullRebuild: boolean;
  /** Итог чистки кэша OpenCodeRAG (null = чистка не запускалась). */
  opencodeCleanup: {
    removed: string[];
    absent: string[];
    failed: { path: string; message: string }[];
  } | null;
}
