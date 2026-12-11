import { ZH } from "./i18n-zh";

// =============================================================================
// lib/i18n.ts — переводы интерфейса.
//
// ПРАВИЛО ПРОЕКТА: исходный текст пишется по-русски прямо в компоненте и
// оборачивается в t("..."). Английский перевод лежит в словаре EN ниже.
// Меняешь русский текст — сразу поправь и его ключ в словаре, иначе останется
// старый перевод (это и есть «синхронизация ru/en»).
//
// Подстановки: t("файлов: {n}", { n: 5 }).
// Текущий язык хранится в модуле: провайдер в components/LangContext.tsx
// выставляет его при смене, и все компоненты перерисовываются.
// =============================================================================

export type Lang = "ru" | "en" | "zh";

/** Доступные языки (выпадающий список в «Настройках»). */
export const LANGS: { id: Lang; label: string }[] = [
  { id: "ru", label: "Русский" },
  { id: "en", label: "English" },
  { id: "zh", label: "简体中文" },
];

/** Текущий язык (по умолчанию английский). */
let current: Lang = "en";

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang): void {
  current = lang;
}

/** Локаль для дат и времени под текущий язык интерфейса. */
export function dateLocale(): string {
  return current === "ru" ? "ru-RU" : current === "zh" ? "zh-CN" : "en-US";
}

/** Перевод фразы: для ru возвращаем как есть, для en/zh — из словаря.
 *  Цепочка фолбэка: zh -> en -> ru (если ключа нет в китайском, покажем английский). */
export function t(text: string, vars?: Record<string, string | number>): string {
  let out = text;
  if (current === "en") out = EN[text] ?? text;
  else if (current === "zh") out = ZH[text] ?? EN[text] ?? text;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      out = out.split(`{${name}}`).join(String(value));
    }
  }
  return out;
}

/**
 * Английский словарь: ключ = русский оригинал из компонента.
 * Группируем по месту, чтобы было проще поддерживать.
 */
export const EN: Record<string, string> = {
  // --- Меню ---
  "Начало": "Start",
  "Обзор": "Overview",
  "Источники": "Sources",
  "Эмбеддер": "Embedder",
  "Индексация": "Indexing",
  "Поиск": "Search",
  "Настройки": "Settings",
  "Тема": "Theme",
  "Развернуть меню": "Expand menu",
  "Свернуть меню": "Collapse menu",
  "Свернуть или развернуть меню": "Collapse or expand the menu",
  "Включить светлую тему": "Switch to the light theme",
  "Включить тёмную тему": "Switch to the dark theme",

  // --- Бейджи статуса ---
  "Коллекция": "Collection",
  "нет связи": "offline",
  "не создана": "not created",
  " точек": " points",
  " (ошибка)": " (error)",
  "opencode запущен": "opencode running",
  "opencode закрыт": "opencode closed",
  "запущен": "running",
  "закрыт": "closed",
  "Индексация идёт…": "Indexing…",
  "Открыть настройки Qdrant": "Open Qdrant settings",
  "Открыть настройки эмбеддера": "Open embedder settings",
  "Открыть поиск по коллекции": "Open search in the collection",
  "opencode запущен: вывести его окно поверх остальных": "opencode is running: bring its window to the front",
  "opencode закрыт: открыть его": "opencode is closed: launch it",

  // --- Плашка версии ---
  "Скрыть сообщение": "Hide the message",
  "Проверить новые версии на GitHub": "Check for new versions on GitHub",
  "Обновиться": "Update",
  "Обновить сейчас": "Update now",

  // --- Лог ---
  "Лог": "Log",
  "из": "of",
  "Все строки": "All lines",
  "Успех (+)": "Success (+)",
  "Ошибки (!)": "Errors (!)",
  "Предупреждения (−)": "Warnings (−)",
  "Инфо": "Info",
  "автоскролл": "auto-scroll",
  "Поиск по логу…": "Search the log…",
  "Показать только строки с этим текстом": "Show only lines containing this text",
  "Прокручивать лог вниз автоматически": "Scroll the log automatically",
  "Фильтр по типу строки": "Filter by line type",
  "Под фильтр ничего не попало.": "Nothing matches the filter.",
  "Лог появится здесь после запуска индексации.": "The log will appear here once indexing starts.",

  // --- Настройки: язык и бэкап ---
  "Язык интерфейса": "Interface language",
  "Русский текст остаётся исходным, английский перевод синхронизируется с ним.":
    "Russian stays the source text; the English translation is kept in sync with it.",
  "Сохранение настроек": "Settings backup",
  "Копия data/config.json в JSON-файл. Внимание: в копии есть и ключи API — храни файл аккуратно.":
    "A copy of data/config.json as a JSON file. Note: the copy contains API keys too — keep the file safe.",
  "Папка, куда сохранить копию настроек": "Folder to save the settings copy to",
  "папка для копии": "folder for the copy",
  "Выбрать": "Choose",
  "Сохранить сейчас": "Save now",
  "Включить или выключить авто-бэкап настроек": "Enable or disable automatic settings backup",
  "Авто: каждые": "Auto: every",
  "Как часто сохранять копию настроек": "How often to save a settings copy",
  "Единица интервала: часы или дни": "Interval unit: hours or days",
  "часы": "hours",
  "дни": "days",
  "Папка для авто-копий настроек": "Folder for automatic settings copies",
  "папка для авто-копий": "folder for automatic copies",
  "Потяни: отступ между меню и контентом": "Drag: gap between menu and content",
  "Потяни: ширина лога": "Drag: log width",
  "Потяни: отступ лога от края": "Drag: log gap from the edge",
  "или путь на диске: D:\\backup\\lora_exp_1.json": "or a path on disk: D:\\backup\\lora_exp_1.json",
  "имя новой коллекции, например lora_import": "new collection name, e.g. lora_import",

  // --- Общее ---
  "Загрузка…": "Loading…",
  "Загружаю…": "Loading…",
  "Сохранение…": "Saving…",
  "Готово": "Done",
  "Закрыть": "Close",

  // --- Авто (внутри «Индексации») ---
  "Режим автоиндексации": "Auto-indexing mode",
  "Индексирует через равные промежутки времени.": "Indexes at equal time intervals.",
  "Каждые": "Every",
  "Единица": "Unit",
  "минуты": "minutes",
  "Статус": "Status",
  "Настройка режима «по изменениям»": "Settings for the “on changes” mode",
  "Пауза после изменения, секунд": "Pause after a change, seconds",
  "Слежение за папками: индексация после правок файлов (расписание при этом гаснет)":
    "Folder watching: index after file edits (this turns the schedule off)",
  "Переключить режим по изменениям": "Toggle the on-changes mode",
  "Индексация по таймеру (слежение за файлами при этом гаснет)":
    "Timer-based indexing (this turns folder watching off)",
  "Переключить режим по расписанию": "Toggle the scheduled mode",
  "Через сколько единиц времени запускать индексацию": "How many time units between indexing runs",
  "Единица интервала: минуты, часы или дни": "Interval unit: minutes, hours or days",
  "Сколько ждать тишины после последней правки перед запуском индексации":
    "How long to wait for silence after the last edit before indexing",

  // --- Эмбеддер ---
  "Провайдер эмбеддингов": "Embedding provider",
  "Локальный сервер · Ollama / vLLM / LM Studio": "Local server · Ollama / vLLM / LM Studio",
  "Облачный API · OpenAI-совместимый": "Cloud API · OpenAI-compatible",
  "Тестовый · без сети": "Test · offline",
  "Настройки локального сервера": "Local server settings",
  "Модель": "Model",
  "Например: qwen3-embedding:4b. Можно не вводить руками:":
    "For example: qwen3-embedding:4b. Or pick from the list:",
  "Настройки облачного API": "Cloud API settings",
  "Base URL (OpenAI-совместимый)": "Base URL (OpenAI-compatible)",
  "Например: text-embedding-3-small, voyage-code-3":
    "For example: text-embedding-3-small, voyage-code-3",
  "· ключ сохранён": "· key saved",
  "Тестовый провайдер": "Test provider",
  "Размерность вектора (dim)": "Vector dimension (dim)",
  "Пока ничего не сохранено.": "Nothing saved yet.",
  "Список моделей сервера: выбери нужную (или введи вручную через ✎)":
    "Server model list: pick one (or type it manually via ✎)",
  "Ввести модель вручную": "Type the model manually",
  "Имя модели эмбеддингов, например qwen3-embedding:4b или text-embedding-3-small":
    "Embedding model name, e.g. qwen3-embedding:4b or text-embedding-3-small",
  "Запросить у сервера список доступных моделей": "Request the list of available models from the server",
  "Локальный сервер понимает и Ollama, и vLLM/LM Studio; облачный API — любой OpenAI-совместимый":
    "The local server can be Ollama or vLLM/LM Studio; the cloud API can be any OpenAI-compatible one",
  "Адрес локального сервера: у Ollama обычно 11434, у vLLM/LM Studio свой порт с путём /v1":
    "Local server address: Ollama is usually 11434, vLLM/LM Studio use their own port with /v1",
  "Корень OpenAI-совместимого API, обычно оканчивается на /v1":
    "OpenAI-compatible API root, usually ending in /v1",
  "Уходит в заголовке Authorization: Bearer; хранится только на этом компьютере":
    "Sent as Authorization: Bearer; stored only on this computer",
  "Размерность тестовых векторов (для проверки пайплайна)":
    "Test vector dimension (for pipeline checks)",
  "Подпись, чтобы отличать подключения с одинаковым URL":
    "A label to tell connections with the same URL apart",
  "подпись (необязательно), например «Лора · qwen3-embedding»":
    "label (optional), e.g. “Lore · qwen3-embedding”",
  "Добавить текущий сервер и модель в список подключений":
    "Add the current server and model to the connection list",
  "Сделать это подключение активным (тип, URL и модель)":
    "Make this connection active (type, URL and model)",
  "Удалить подключение": "Delete the connection",
  "Один пробный текст: проверяем, что сервер отвечает, и узнаём размерность":
    "One test text: check the server responds and learn the dimension",
  "Записать настройки эмбеддера в конфиг": "Save the embedder settings to the config",

  // --- Индексация ---
  "Проверяю кэш OpenCodeRAG…": "Checking the OpenCodeRAG cache…",
  "кэш OpenCodeRAG": "OpenCodeRAG cache",
  "opencode откроется автоматически": "opencode will reopen automatically",
  "Отчёт последней индексации": "Last indexing report",
  "обновлено файлов": "files updated",
  "пропущено (без изменений)": "skipped (unchanged)",
  "кусков залито": "chunks uploaded",
  "Хранить последних прогонов": "Keep the last runs",
  "Удалять старше": "Delete older than",
  "Все статусы": "All statuses",
  "Успех": "Success",
  "Ошибка": "Error",
  "Отменено": "Cancelled",
  "Когда": "When",
  "Что": "What",
  "Время": "Time",
  "Файлы": "Files",
  "Куски": "Chunks",
  "Ошибки": "Errors",
  "Пока пусто — прогонов ещё не было.": "Empty so far — no runs yet.",
  "Экспорт чанков в JSON": "Export chunks to JSON",
  "Что экспортировать": "What to export",
  "Загружаю список коллекций…": "Loading the collection list…",
  "Коллекций нет.": "No collections.",
  "включить векторы": "include vectors",
  "В загрузки": "To Downloads",
  "В свою папку": "To my folder",
  "Указать путь": "Specify a path",
  "Выгружаю…": "Exporting…",
  "Остановить индексацию после текущего файла": "Stop indexing after the current file",
  "Запустить инкрементальную индексацию: обновятся только изменённые файлы":
    "Start incremental indexing: only changed files are updated",
  "Удалить все векторы и манифест, затем проиндексировать всё заново":
    "Delete all vectors and the manifest, then reindex everything",
  "Экспорт чанков в JSON (формат raghive-chunks)": "Export chunks to JSON (raghive-chunks format)",
  "Импорт чанков из JSON (raghive-chunks или старый chunks.json)":
    "Import chunks from JSON (raghive-chunks or the old chunks.json)",
  "Импорт чанков из JSON": "Import chunks from JSON",
  "Удалить векторы, манифест и кэш OpenCodeRAG, затем проиндексировать всё заново":
    "Delete vectors, manifest and the OpenCodeRAG cache, then reindex everything",
  "Удалить векторы и манифест, кэш OpenCodeRAG не трогать":
    "Delete vectors and manifest, keep the OpenCodeRAG cache",
  "Ничего не пересобирать": "Do not rebuild anything",
  "Закроет все процессы opencode и откроет его снова после индексации":
    "Closes all opencode processes and reopens it after indexing",
  "Индексировать, не закрывая opencode (может быть менее корректно)":
    "Index without closing opencode (may be less accurate)",
  "Не запускать индексацию": "Do not start indexing",
  "Удалить весь журнал прогонов безвозвратно": "Delete the whole run journal permanently",
  "Не очищать журнал": "Keep the journal",
  "Удалить весь журнал прогонов": "Delete the whole run journal",
  "Сколько последних прогонов держать в журнале (0 = без ограничения)":
    "How many recent runs to keep (0 = unlimited)",
  "Удалять записи журнала старше этого значения (0 = не удалять)":
    "Delete journal entries older than this (0 = never)",
  "Единица возраста: часы или дни": "Age unit: hours or days",
  "Показывать прогоны с этой даты": "Show runs from this date",
  "Показывать прогоны по эту дату": "Show runs up to this date",
  "Фильтр по статусу прогона": "Filter by run status",
  "Поиск по файлам и ошибкам": "Search files and errors",
  "Файл или ошибка…": "File or error…",
  "Нажми, чтобы раскрыть ошибки этого прогона": "Click to expand this run's errors",
  "Закрыть окно экспорта": "Close the export window",
  "Выбери, какие коллекции выгружать (можно несколько)":
    "Pick which collections to export (several allowed)",
  "Включить сами векторы: файл больше, зато импорт без пересчёта":
    "Include the vectors themselves: a bigger file, but import without recomputing",
  "Сохранить в папку загрузок (путь определяется сам)":
    "Save to the Downloads folder (detected automatically)",
  "Сохранить в постоянную папку — она запомнится":
    "Save to a permanent folder — it will be remembered",
  "Постоянная папка для экспорта": "Permanent export folder",
  "папка не выбрана": "no folder selected",
  "Выбрать папку": "Choose a folder",
  "Указать папку только для этого экспорта": "Specify a folder just for this export",
  "Разовый путь: папка для этой выгрузки": "One-off path: folder for this export",
  "Выгрузить выбранные коллекции в JSON-файлы": "Export the selected collections to JSON files",

  // --- Обзор ---
  "размерность векторов (dim)": "vector dimension (dim)",
  "модель, под которую создана коллекция": "the model the collection was created for",
  "· удалено": "· deleted",
  "источников": "sources",
  "активная коллекция": "active collection",
  "файлов в последнем прогоне": "files in the last run",
  "Перечитать состояние базы и конфиг": "Re-read the database state and config",
  "Перейти к запуску индексации": "Go to indexing",
  "Открыть веб-панель Qdrant (список коллекций) в браузере":
    "Open the Qdrant web panel (collection list) in the browser",

  // --- Поиск ---
  "Запрос по смыслу (не по словам — по значению)": "Query by meaning (not by words)",
  "Коллекций нет": "No collections",
  "нажми на плитку, чтобы рассмотреть полностью": "click a tile to see it in full",
  "Настройки выдачи": "Retrieval settings",
  "Гибридный поиск": "Hybrid search",
  "Числа и аббревиатуры (даты, артикулы, сокращения) — родная стихия поиска по словам.":
    "Numbers and abbreviations (dates, SKUs, acronyms) are where word search shines.",
  "Вопрос своими словами: поиск идёт по смыслу, а не по точным словам":
    "Ask in your own words: search goes by meaning, not exact words",
  "Например: как настроить резервное копирование?":
    "For example: how do I set up a backup?",
  "Найти похожие куски в выбранной коллекции": "Find similar chunks in the selected collection",
  "Открыть кусок целиком": "Open the chunk in full",
  "Открыть папку с файлом в проводнике": "Open the file's folder in Explorer",
  "Открыть в проводнике": "Open in Explorer",
  "Отбрасывает куски, заметно слабее лучшего результата":
    "Drops chunks clearly weaker than the best result",
  "Включить/выключить умную отсечку относительно лучшего результата":
    "Enable/disable smart cutoff relative to the best result",
  "Переключить умную отсечку": "Toggle smart cutoff",

  // --- Настройки ---
  "Локальный контейнер обычно http://localhost:6333":
    "A local container is usually http://localhost:6333",
  "Имя коллекции": "Collection name",
  "Сменишь имя — база станет «пустой», старая коллекция останется в Qdrant.":
    "Changing the name makes the base look empty; the old collection stays in Qdrant.",
  "API-ключ Qdrant (если задан в контейнере)": "Qdrant API key (if set in the container)",
  "Для локального docker-контейнера без ключа — оставь пустым.":
    "Leave empty for a local docker container without a key.",
  "Чанкование": "Chunking",
  "Размер куска, символов": "Chunk size, characters",
  "Перекрытие, символов": "Overlap, characters",
  "Перекрытие должно быть меньше размера куска.": "Overlap must be smaller than the chunk size.",
  "включена": "enabled",
  "выключена": "disabled",
  "Пути кэша (по одному на строку)": "Cache paths (one per line)",
  "Можно вписать вручную или добавить папку кнопкой ниже.":
    "Type them manually or add a folder with the button below.",
  "Путей к кэшу нет. Добавь папку или впиши путь вручную.":
    "No cache paths. Add a folder or type a path.",
  "Сохранить копию настроек прямо сейчас": "Save a settings copy right now",
  "Куда консоль обращается за векторами (REST API Qdrant)":
    "Where the console reaches the vectors (Qdrant REST API)",
  "В этой коллекции живут векторы: сюда пишет индексация, отсюда читает поиск":
    "This collection holds the vectors: indexing writes here, search reads here",
  "Если Qdrant запущен с ключом доступа: он уходит в заголовке api-key":
    "If Qdrant runs with an access key: it is sent in the api-key header",
  "не задан": "not set",
  "Длина одного куска текста в символах": "Length of one text chunk in characters",
  "Сколько символов соседние куски делят между собой, чтобы не рвать смысл на границе":
    "How many characters adjacent chunks share so meaning isn't torn at the boundary",
  "Один путь на строку: папки кэша, которые можно удалить при полной пересборке":
    "One path per line: cache folders that can be deleted on a full rebuild",
  "Выбрать папку кэша в проводнике": "Pick the cache folder in Explorer",
  "Глобально скрыть или разрешить чистку кэша OpenCodeRAG при пересборке":
    "Globally hide or allow OpenCodeRAG cache cleanup on rebuild",
  "Открыть выбор папок отсюда": "Open the folder picker from here",
  "Убрать путь из списка": "Remove the path from the list",
  "Удалить все векторы и создать коллекцию заново": "Delete all vectors and recreate the collection",
  "Ничего не делать": "Do nothing",
  "Очистить коллекцию и манифест: нужна при смене модели эмбеддера":
    "Clear the collection and manifest: needed when the embedding model changes",

  // --- Начало ---
  "необязательно": "optional",
  "Сначала установи и запусти Ollama.": "Install and start Ollama first.",
  "Путь к opencode.json (пусто = найти автоматически)":
    "Path to opencode.json (empty = find automatically)",
  "перезапустить opencode после записи": "restart opencode after writing",
  "текущая сессия закроется и откроется снова":
    "the current session will close and reopen",
  "В конфиг будет добавлено (старый файл сохранится как .bak):":
    "This will be added to the config (the old file is kept as .bak):",
  "Лог установки": "Install log",
  "Перепроверить всё окружение заново": "Re-check the whole environment",
  "Выполнить это действие автоматически": "Run this action automatically",
  "Скачать официальный установщик Ollama и открыть его окна (необязательно)":
    "Download the official Ollama installer and open its windows (optional)",
  "Какая эмбед-модель Ollama скачается по кнопке ниже":
    "Which Ollama embedding model the button below downloads",
  "Укажи путь к opencode.json, если автоматический поиск не нашёл нужный":
    "Specify the opencode.json path if the automatic search missed it",
  "После записи конфига opencode будет закрыт и открыт заново":
    "After writing the config, opencode will be closed and reopened",
  "Вписать MCP-сервер raghive в конфиг opencode (сохранит бэкап .bak)":
    "Write the raghive MCP server into the opencode config (keeps a .bak backup)",

  // --- Источники ---
  "Расширения файлов (через запятую)": "File extensions (comma-separated)",
  "Исключить имена с префиксом (через запятую)": "Exclude names with a prefix (comma-separated)",
  "Открыть виндовый проводник и выбрать папку": "Open Windows Explorer and pick a folder",
  "Открыть виндовый проводник и выбрать один файл":
    "Open Windows Explorer and pick a single file",
  "Убрать источник": "Remove the source",
  "Какие расширения читать в этой папке (через запятую, например .txt, .md, .pdf)":
    "Which extensions to read in this folder (comma-separated, e.g. .txt, .md, .pdf)",
  "Префиксы имён папок и файлов, которые пропускать при обходе (через запятую)":
    "Name prefixes of folders and files to skip while walking (comma-separated)",
  "Проверить, что попадёт в базу: файлы, размер, расширения":
    "Check what will land in the base: files, size, extensions",

  // --- Браузер папок ---
  "Выбери папку для индексации": "Pick a folder to index",
  "[Д]": "[D]",
  "Папок нет": "No folders",

  // --- Горячие клавиши ---
  "Вернуть комбинации по умолчанию": "Restore the default shortcuts",
  "Назначить комбинацию": "Assign a shortcut",

  // --- Импорт ---
  "Новая коллекция": "New collection",
  "Загружаю коллекции…": "Loading collections…",
  "Добавить/обновить": "Add/update",
  "совпавшие id перезапишутся, остальные добавятся":
    "matching ids are overwritten, the rest are added",
  "Заменить всё": "Replace everything",
  "сначала стереть выбранные коллекции": "erase the selected collections first",
  "Да, стереть данные в целевых коллекциях":
    "Yes, erase the data in the target collections",
  "Обновить манифест": "Update the manifest",
  "Запускаю…": "Starting…",
  "Формат: raghive-chunks v1 или старый chunks.json":
    "Format: raghive-chunks v1 or the old chunks.json",
  "Закрыть окно импорта": "Close the import window",
  "Открыть выбор JSON-файлов (можно несколько)":
    "Open the JSON file picker (several allowed)",
  "Убрать файл": "Remove the file",
  "Полный путь к JSON-файлу на диске": "Full path to a JSON file on disk",
  "Добавить этот путь к списку файлов импорта":
    "Add this path to the import file list",
  "Убрать путь": "Remove the path",
  "Разобрать выбранные файлы: формат, куски, векторы, модель":
    "Analyze the selected files: format, chunks, vectors, model",
  "Пересчитать векторы текущим эмбеддером": "Recompute vectors with the current embedder",
  "Залить векторы из файла как есть (поиск может врать)":
    "Upload the file's vectors as-is (search may be wrong)",
  "Не импортировать": "Do not import",
  "Создать новую коллекцию с заданным именем": "Create a new collection with the given name",
  "Имя новой коллекции в Qdrant": "Name of the new Qdrant collection",
  "Залить в уже существующие коллекции (можно несколько)":
    "Upload into existing collections (several allowed)",
  "Куда залить данные (можно несколько коллекций)":
    "Where to upload the data (several collections allowed)",
  "Существующие id перезапишутся, новые добавятся":
    "Existing ids are overwritten, new ones added",
  "Сначала стереть всё содержимое целевых коллекций":
    "Erase all target collection contents first",
  "Подтверждение: данные в целевых коллекциях будут стёрты":
    "Confirmation: data in the target collections will be erased",
  "Чтобы индексация знала, что импортированные файлы уже залиты":
    "So indexing knows the imported files are already uploaded",
  "Запустить импорт в фоне: окно можно будет закрыть":
    "Start the import in the background: the window can be closed",
  "Закрыть окно (импорт продолжится в фоне)":
    "Close the window (the import continues in the background)",
  "Скрыть окно": "Hide the window",
  "Скрыть окно прогресса": "Hide the progress window",

  // --- Примеры путей в подсказках ---
  "<папка проекта>\\.opencode\\wiki": "<project folder>\\.opencode\\wiki",
  "<папка проекта>\\.opencode\\rag_db": "<project folder>\\.opencode\\rag_db",
  "C:\\Users\\<имя>\\Documents\\<проект>\\.opencode\\wiki":
    "C:\\Users\\<name>\\Documents\\<project>\\.opencode\\wiki",
  "D:\\проекты\\<проект>\\.opencode\\rag_db": "D:\\projects\\<project>\\.opencode\\rag_db",
  "C:\\Users\\<имя>\\.config\\opencode": "C:\\Users\\<name>\\.config\\opencode",

  // --- Вкладки: длинные пояснения и оставшиеся подписи ---
  "Один режим за раз: включаешь один — второй выключается сам.":
    "One mode at a time: enabling one turns the other off.",
  "По изменениям файлов": "On file changes",
  "Следит за папками-источниками и запускает индексацию после правок (с паузой).":
    "Watches source folders and indexes after edits (with a pause).",
  "По расписанию": "On a schedule",
  "Проверяю…": "Checking…",
  "Работает, пока запущено приложение (start.bat / npm start). Прогресс индексации виден на вкладке «Индексация».":
    "Runs while the app is running (start.bat / npm start). Indexing progress is on the “Indexing” tab.",
  "Чем больше пауза, тем реже индексация при массовой правке файлов.":
    "The longer the pause, the rarer indexing during bulk edits.",
  "Сменишь модель эмбеддингов — размерность векторов изменится, и коллекцию придётся пересоздать (кнопка в «Настройках»). Векторы разных моделей несравнимы между собой.":
    "Changing the embedding model changes the vector dimension, so the collection must be recreated (button in “Settings”). Vectors from different models are not comparable.",
  "Ключ хранится в data/config.json на твоей машине (в UI никогда не показывается целиком).":
    "The key is stored in data/config.json on your machine (never shown in full in the UI).",
  "Векторы считаются из sha256 текста: детерминированные, но БЕЗ смыслового поиска. Годится только чтобы проверить пайплайн (чанкование, Qdrant, поиск) без сервера и без ключа.":
    "Vectors are derived from the text's sha256: deterministic, but WITHOUT semantic search. Only useful to test the pipeline (chunking, Qdrant, search) with no server and no key.",
  "Наборы «сервер + модель» под своими подписями: даже с одним URL можно держать разные модели. Ключ API тут не хранится — он один общий у облачного провайдера.":
    "“Server + model” presets with their own labels: even with one URL you can keep different models. The API key is not stored here — it is shared for the cloud provider.",
  "Сохранить текущее": "Save current",
  "Применить": "Apply",
  "Проверка и сохранение": "Test and save",
  "«Проверить» шлёт один пробный текст и показывает размерность — можно тестировать до сохранения.":
    "“Test” sends one sample text and shows the dimension — you can try before saving.",
  "Сохранить": "Save",
  "Запуск": "Run",
  "Инкрементально: только изменённые файлы.": "Incremental: only changed files.",
  "Полная пересборка": "Full rebuild",
  "Будут удалены": "Will be deleted",
  "все векторы": "all vectors",
  "Чистка кэша OpenCodeRAG выключена во вкладке «Настройки» — можно только пересобрать.":
    "OpenCodeRAG cache cleanup is off in “Settings” — you can only rebuild.",
  "Дополнительно можно удалить": "Optionally you can also delete",
  "— это собственный индекс плагина OpenCodeRAG по файлам проекта. opencode может отвечать по нему даже после того, как база RAG пересобрана, — получаются «фантомные» знания. Где лежит кэш — смотри в «Настройках» перед нажатием.":
    "— this is the OpenCodeRAG plugin's own index of project files. opencode may answer from it even after the RAG base is rebuilt, producing “phantom” knowledge. Where the cache lives is shown in “Settings”.",
  "Если плагин OpenCodeRAG включён, он может собрать wiki заново при следующем запуске opencode — тогда чистку придётся повторить.":
    "If the OpenCodeRAG plugin is enabled, it may rebuild the wiki on the next opencode start, so you would have to clean again.",
  "Отмена": "Cancel",
  "opencode сейчас запущен": "opencode is running",
  "Найдено процессов:": "Processes found:",
  ". opencode держит открытыми файлы кэша/wiki и может мешать корректной работе базы во время индексации. Закрой его вручную через диспетчер задач или разреши консоли закрыть самой.":
    ". opencode keeps cache/wiki files open and may interfere with the base during indexing. Close it via Task Manager, or let the console close it.",
  "после завершения индексации.": "after indexing finishes.",
  "Закрыть opencode и продолжить": "Close opencode and continue",
  "Продолжить, не закрывая": "Continue without closing",
  "История индексаций": "Indexing history",
  "Обновить": "Refresh",
  "Журнал будет очищен. Точно?": "The journal will be cleared. Sure?",
  "Да, очистить": "Yes, clear",
  "Очистить": "Clear",
  "0 в поле = без ограничения. Например: хранить 200 прогонов и удалять старше 30 дней.":
    "0 = no limit. For example: keep 200 runs and delete anything older than 30 days.",
  "Ошибок нет.": "No errors.",
  "Файл истории:": "History file:",
  "— обычный JSON, можно просто забрать файл.": "— plain JSON, you can just take the file.",
  "файл сильно больше, зато база восстановится без пересчёта":
    "a much bigger file, but the base restores without recomputing",
  "Куда сохранить": "Where to save",
  "Отпечаток модели не совпадает": "Model fingerprint mismatch",
  "Коллекция создана под": "The collection was created for",
  "Окружение не готово": "The environment is not ready",
  "Последняя индексация": "Last indexing",
  "Индексировать": "Index",
  "Ещё не запускалась. Начни с вкладки «Папки», если база пустая.":
    "Has not run yet. Start with the “Sources” tab if the base is empty.",
  "База": "Database",
  "Действуют и на эту вкладку, и на инструмент rag_search в opencode (MCP).":
    "Applies to this tab and to the rag_search tool in opencode (MCP).",
  "Умная отсечка": "Smart cutoff",
  "Если лучший кусок явно сильнее остальных, слабые отбрасываются автоматически.":
    "If the best chunk is clearly stronger, weak ones are dropped automatically.",
  "Обычный поиск идёт «по смыслу»: он понимает перефраз, но может промахнуться мимо точного имени или редкого слова. Гибрид дополнительно ищет по точным словам (BM25) и смешивает результаты. Выбери, что важнее: скорость или качество.":
    "Plain search goes by meaning: it understands paraphrases but can miss an exact name or a rare word. Hybrid also searches exact words (BM25) and blends the results. Pick what matters more: speed or quality.",
  "Как проверить, что работает:": "How to verify it works:",
  "Точное имя или редкий термин: введи его одним словом и сравни «Выключен» и «B» — гибрид должен поднять куски с этим словом.":
    "An exact name or rare term: type it as a single word and compare “Off” and “B” — hybrid should raise chunks containing it.",
  "Перефраз: спроси своими словами, не используя слов из документов. Тут обычно выигрывает чистый смысл.":
    "A paraphrase: ask in your own words without using the documents' words. Pure meaning usually wins here.",
  "Изменения действуют со следующей индексации. Уже залитые куски не пересчитываются — при желании сделай «Полную пересборку» на вкладке «Индексация».":
    "Changes apply from the next indexing. Already uploaded chunks are not recomputed — do a “Full rebuild” on the “Indexing” tab if you want.",
  "Чистка кэша OpenCodeRAG": "OpenCodeRAG cache cleanup",
  "Эти папки удаляются при «Полной пересборке», если в предупреждении выбрать «Пересобрать и удалить кэш». Нужно, чтобы opencode не отвечал по устаревшей wiki-базе плагина OpenCodeRAG.":
    "These folders are deleted on a “Full rebuild” if you choose “Rebuild and delete cache” in the warning. It keeps opencode from answering from the stale wiki base of the OpenCodeRAG plugin.",
  "+ Добавить папку": "+ Add folder",
  "Обычно кэш лежит внутри папки проекта, где запущен opencode:":
    "The cache usually lives inside the project folder where opencode runs:",
  "Примеры:": "Examples:",
  "Точные пути видны в": "Exact paths are shown in",
  "и папка wiki рядом. Глобальный конфиг opencode (":
    "and the wiki folder next to it. The global opencode config (",
  ") удалять не нужно.": ") does not need to be deleted.",
  "Векторы будут удалены безвозвратно. Точно?": "Vectors will be deleted permanently. Sure?",
  "Да, пересоздать": "Yes, recreate",
  "Пересоздать коллекцию": "Recreate the collection",
  "Проверка окружения: что готово, а что надо доделать. Красное — без этого не заработает, жёлтое — необязательно, зелёное с галочкой — готово.":
    "Environment check: what is ready and what is left. Red — won't work without it, yellow — optional, green with a check — done.",
  "Обновить проверки": "Refresh checks",
  "Эмбед-модель на выбор:": "Embedding model to pick:",
  "Папка индексируется целиком (с выбранными расширениями), отдельный файл — как есть. Повторная индексация обновляет только изменённые файлы.":
    "A folder is indexed entirely (with the selected extensions); a single file as-is. Re-indexing updates only changed files.",
  "Выбран один файл: расширения и исключения не применяются, он индексируется целиком.":
    "A single file is selected: extensions and exclusions don't apply, it is indexed entirely.",
  "Источников пока нет. Добавь папку или отдельный файл — например, свою лору.":
    "No sources yet. Add a folder or a single file.",
  "На уровень выше": "Up one level",
  "Выбрать эту папку": "Choose this folder",
  "Горячие клавиши": "Keyboard shortcuts",
  "Сбросить": "Reset",
  "Нажми на комбинацию и введи новую. Esc — отмена. Одна комбинация = одно действие.":
    "Click a shortcut and press the new one. Esc cancels. One combination = one action.",
  "Выбрать JSON-файлы…": "Choose JSON files…",
  "можно несколько сразу": "several at once",
  "Добавить": "Add",
  "Модель векторов не совпадает": "Vector model mismatch",
  "Подключённая модель:": "Connected model:",
  ". Векторы разных моделей несравнимы — поиск по ним будет врать.":
    ". Vectors from different models are not comparable — search will be wrong.",
  "Перевекторизовать": "Recompute vectors",
  "Загрузить как есть": "Upload as-is",
  "Куда импортировать": "Where to import",
  "Существующая коллекция (можно несколько)": "Existing collection (several allowed)",
  "Недоступно: векторы в файле от другой модели. Перевекторизуй, чтобы класть в существующую коллекцию.":
    "Unavailable: the file's vectors come from another model. Recompute them to use an existing collection.",
  "Как записывать": "How to write",
  "индексация будет знать, что эти файлы уже залиты":
    "indexing will know these files are already uploaded",
  "ИМПОРТ ЧАНКОВ": "IMPORTING CHUNKS",
  "Отменено. Часть точек могла успеть записаться, манифест не обновлён.":
    "Cancelled. Some points may have been written; the manifest was not updated.",

  // --- Динамические строки: автоиндексация ---
  "дн.": "d",
  "ч.": "h",
  "мин.": "min",
  "Выключено": "Off",
  "По изменениям": "On changes",
  "По расписанию: каждые {every}": "On schedule: every {every}",
  "изменений в очереди: {n}": "{n} changes queued",
  "Следующий запуск": "Next run",
  "Пауза после изменения: {sec} с": "Pause after a change: {sec} s",
  "последний автозапуск: {time}": "last auto run: {time}",

  // --- Динамические строки: эмбеддер ---
  "Локальный сервер": "Local server",
  "Облачный API": "Cloud API",
  "Тестовый": "Test",
  "Модели": "Models",
  "доступно моделей: {n}": "{n} models available",
  "список пуст": "the list is empty",
  "API-ключ": "API key",
  "•••••••••••• (оставь пустым, чтобы не менять)": "•••••••••••• (leave empty to keep)",
  "Сохранённые подключения ({n})": "Saved connections ({n})",
  "Проверить": "Test",
  "Тестовому провайдеру подключение не нужно.": "The test provider needs no connection.",
  "Такое подключение уже сохранено.": "This connection is already saved.",

  // --- Динамические строки: обзор ---
  "точек в коллекции": "points in the collection",
  "а текущий эмбеддер даёт dim": "but the current embedder gives dim",
  "Поиск будет врать. Пересоздай коллекцию в «Настройках» и запусти полную индексацию.":
    "Search will be wrong. Recreate the collection in “Settings” and run a full indexing.",
  "Qdrant не отвечает": "Qdrant is not responding",
  "Подними": "Start it",
  "полная пересборка": "full rebuild",
  "инкрементально": "incremental",
  "обновлено": "updated",
  "пропущено": "skipped",
  "кусков": "chunks",
  "ошибок": "errors",

  // --- Динамические строки: поиск ---
  "Найти": "Find",
  "точек": "points",
  "источники:": "sources:",
  "Максимальный вес по запросу:": "Top weight for this query:",
  "лучший по словам:": "best by words:",
  "отсечка:": "cutoff:",
  "отсеяно кусков:": "chunks dropped:",
  "Результаты ({n})": "Results ({n})",
  "Ничего не прошло отсечку. Максимальный вес {score} — попробуй снизить порог ниже этого значения.":
    "Nothing passed the cutoff. Top weight {score} — try lowering the threshold below it.",
  "смысл {dense} · слова {lex}": "meaning {dense} · words {lex}",
  "Выключен · только смысл": "Off · meaning only",
  "A · Быстро": "A · Fast",
  "B · Качественнее": "B · Better quality",
  "Переранжировать уже найденные куски по точным словам. Ничего не меняет в базе.":
    "Re-rank the chunks already found by exact words. Changes nothing in the base.",
  "Плюс полнотекстовый поиск по всей коллекции. Один раз создаст текстовый индекс в Qdrant.":
    "Plus full-text search across the whole collection. Creates a text index in Qdrant once.",
  "смысла": "meaning",
  "кусок": "chunk",
  "проиндексировано:": "indexed:",

  // --- Динамические строки: настройки ---
  "Укажи папку для копии настроек": "Pick a folder for the settings copy",
  "Копия сохранена:": "Copy saved:",
  "Файлы называются raghive-settings-ГГГГММДД-ЧЧММСС.json.":
    "Files are named raghive-settings-YYYYMMDD-HHmmss.json.",
  "Последний:": "Last:",
  "Следующий авто:": "Next auto:",
  "Ошибка:": "Error:",
  "Сейчас:": "Now:",
  "Выключить чистку": "Disable cleanup",
  "Включить чистку": "Enable cleanup",
  "Пересоздать коллекцию «{name}»: старые векторы удаляются, создаётся новая пустая коллекция под текущий эмбеддер, манифест сбрасывается — все файлы будут переиндексированы. Нужна при смене модели эмбеддингов (dim не совпадает) или если база совсем «заросла».":
    "Recreate the collection “{name}”: the old vectors are deleted, a new empty collection is created for the current embedder, the manifest is reset and all files will be reindexed. Needed when the embedding model changes (dim differs) or the base has grown messy.",

  // --- Динамические строки: начало ---
  "Всё готово": "All ready",
  "Есть незакрытые шаги": "Some steps are still open",
  "Установить Ollama": "Install Ollama",
  "Скачать модель в фоне": "Download the model in the background",
  "Скачать выбранную модель": "Download the selected model",
  "Записать MCP за меня": "Write MCP for me",
  "Перейти": "Go",
  "Установить Docker Desktop": "Install Docker Desktop",
  "Запустить Docker Desktop": "Start Docker Desktop",
  "Поднять Qdrant": "Start Qdrant",
  "Открыть opencode": "Open opencode",
  "Записать за меня": "Write it for me",
  "~275 МБ": "~275 MB",
  "~670 МБ": "~670 MB",
  "~2.5 ГБ": "~2.5 GB",
  "самая лёгкая и быстрая": "lightest and fastest",
  "средняя, качество выше": "medium, better quality",
  "лучшее качество, но тяжёлая": "best quality, but heavy",

  // --- Динамические строки: источники ---
  "Б": "B",
  "КБ": "KB",
  "МБ": "MB",
  "файл": "file",
  "папка": "folder",
  "файлов": "files",
  "путь не найден": "path not found",
  "Этот путь уже добавлен": "This path is already added",
  "+ Добавить файл": "+ Add file",

  // --- Динамические строки: прочее ---
  "Корень": "Root",
  "Ошибка навигации": "Navigation error",
  "нажми клавиши…": "press the keys…",
  "шагов": "steps",
  "Продолжить": "Resume",
  "Пауза": "Pause",
  "Завершено с ошибками: записано {points} точек, файлов с ошибками {failed}. Подробности — в логе сервера.":
    "Finished with errors: {points} points written, {failed} files failed. See the server log for details.",
  "Всё ок: записано {points} точек": "All good: {points} points written",
  "в": "in",
  "авто": "auto",
  "Впиши имя новой коллекции.": "Enter the new collection name.",
  "Выбери хотя бы один JSON-файл.": "Pick at least one JSON file.",
  "Выбери хотя бы одну коллекцию.": "Pick at least one collection.",
  "инкремент": "incremental",
  "Начать": "Start",
  "неизвестна": "unknown",
  "нет": "no",
  "Остановить": "Stop",
  "Отметь хотя бы одну существующую коллекцию.": "Tick at least one existing collection.",
  "Пересобрать без удаления": "Rebuild without deleting",
  "Пересобрать и удалить кэш": "Rebuild and delete cache",
  "Подтверди замену: данные в целевых коллекциях будут стёрты.": "Confirm the replacement: data in the target collections will be erased.",
  "полная": "full",
  "Проверить файлы": "Check files",
  "расписание": "schedule",
  "Укажи папку для сохранения.": "Pick a folder to save to.",
  "Укажите путь к кэшу в настройках: вкладка «Настройки» → «Чистка кэша OpenCodeRAG» → «+ Добавить папку» или впиши путь вручную.": "Set the cache path in the settings: “Settings” tab → “OpenCodeRAG cache cleanup” → “+ Add folder”, or type the path manually.",
  "Чистка кэша выключена в «Настройках».": "Cache cleanup is off in “Settings”.",
  "Максимум кусков": "Max chunks",
  "Сколько кусков максимум вернуть из базы": "Maximum chunks to return from the base",
  "Сколько кусков максимум вернуть. Для файла на 100к слов (это ~600 кусков) обычно хватает 5–10.": "Maximum chunks to return. For a 100k-word file (~600 chunks), 5–10 is usually enough.",
  "Минимальный вес куска": "Minimum chunk weight",
  "Кусок вставляется, только если его вес не ниже этого порога": "A chunk is included only if its weight is at least this threshold",
  "Кусок вставляется, только если его вес не ниже порога. 0.3 — разумный старт; смотри на «максимальный вес» выше и подстраивай.": "A chunk is included only if its weight is at least the threshold. 0.3 is a sensible start; watch the “top weight” above and tune.",
  "Не ниже доли от лучшего": "At least this share of the best",
  "Куски слабее этой доли от лучшего результата не вставляются": "Chunks weaker than this share of the best result are dropped",
  "Куски слабее этой доли от лучшего результата не вставляются. 70% — мягко, 90% — жёстко.": "Chunks weaker than this share of the best result are dropped. 70% is soft, 90% is strict.",
  "Не дальше отрыва от лучшего": "No further than this gap from the best",
  "Куски, отставшие от лучшего больше чем на эту величину, не вставляются": "Chunks further than this from the best are dropped",
  "И куски, отставшие от лучшего больше чем на эту величину веса.": "And chunks further from the best than this weight gap.",
  "Баланс: смысл ↔ слова": "Balance: meaning ↔ words",
  "Доля смыслового поиска в итоговом весе; остальное — точные слова": "Share of semantic search in the final weight; the rest is exact words",
  "100% — решают только векторы, 0% — только точные слова. 60% — разумный старт.": "100% means vectors only, 0% means exact words only. 60% is a sensible start.",
  "с": "s",
  "Последняя ошибка:": "Last error:",
  "файлов всего:": "files total:",
  "ФАТАЛЬНО:": "FATAL:",
  "(определяется автоматически)": "(detected automatically)",
  "Формат: JSON (raghive-chunks v1)": "Format: JSON (raghive-chunks v1)",
  "Вкладка «Начало»": "The “Start” tab",
  "Вкладка «Обзор»": "The “Overview” tab",
  "Вкладка «Источники»": "The “Sources” tab",
  "Вкладка «Эмбеддер»": "The “Embedder” tab",
  "Вкладка «Индексация»": "The “Indexing” tab",
  "Вкладка «Поиск»": "The “Search” tab",
  "Вкладка «Настройки»": "The “Settings” tab",
  "Фокус на поле поиска": "Focus the search field",
  "opencode.json не найден": "opencode.json not found",
  "Уже есть: на Node.js работает сама консоль и MCP-сервер для opencode.": "Already there: the console itself and the MCP server for opencode run on Node.js.",
  "Слишком старый Node.js. Обнови с https://nodejs.org (20 или новее).": "Node.js is too old. Update it from https://nodejs.org (20 or newer).",
  "установлен и запущен": "installed and running",
  "установлен, но не запущен": "installed but not running",
  "не установлен": "not installed",
  "Нужен, чтобы держать Qdrant в контейнере. Установщик откроет свои окна — куда ставить, решаешь ты.": "Needed to keep Qdrant in a container. The installer opens its own windows — where to install is up to you.",
  "Qdrant (векторная база)": "Qdrant (vector database)",
  "Векторы хранятся тут. Консоль может поднять контейнер qdrant сама.": "Vectors are stored here. The console can start the qdrant container itself.",
  "Ollama (локальный эмбеддер)": "Ollama (local embedder)",
  "не запущена (необязательно, если есть облачный API-ключ)": "not running (optional if you have a cloud API key)",
  "Нужна только для локальных эмбеддингов. Модель можно выбрать и скачать ниже.": "Only needed for local embeddings. You can pick and download a model below.",
  " (модель есть)": " (model present)",
  " (модели нет)": " (model missing)",
  " (Ollama не отвечает)": " (Ollama not responding)",
  " (ключ есть)": " (key set)",
  " (нет ключа)": " (no key)",
  "тестовый провайдер (без смысла в векторах)": "test provider (vectors carry no meaning)",
  "Эмбеддер выбран и готов": "Embedder selected and ready",
  "Провайдер, модель и ключ настраиваются на вкладке «Эмбеддер».": "Provider, model and key are configured on the “Embedder” tab.",
  "Добавлены источники": "Sources added",
  "ни одной папки/файла": "no folders/files",
  "Папки или файлы, которые попадут в базу, добавляются на вкладке «Источники».": "Folders or files that go into the base are added on the “Sources” tab.",
  "коллекция не создана": "collection not created",
  "База проиндексирована": "Base indexed",
  "Запусти индексацию на вкладке «Индексация» (можно с автообновлением).": "Start indexing on the “Indexing” tab (auto-update works too).",
  "MCP-подключение в opencode": "MCP connection in opencode",
  "Консоль сама впишет сервер raghive в opencode.json (сделает бэкап файла). ": "The console will add the raghive server to opencode.json itself (keeping a backup). ",
  "После записи opencode можно перезапустить автоматически.": "After writing, opencode can be restarted automatically.",
  "не запущен": "not running",
  "Это приложение, которое будет спрашивать базу через MCP.": "The app that will query the base via MCP.",
  "Docker Desktop не найден — сначала установи его": "Docker Desktop not found — install it first",
  "Docker Desktop запускается… подожди минуту и нажми «Обновить проверки».": "Docker Desktop is starting… wait a minute and press “Refresh checks”.",
  "Docker не запущен — сначала запусти Docker Desktop": "Docker is not running — start Docker Desktop first",
  "Контейнер qdrant запущен.": "Qdrant container started.",
  "Контейнер qdrant создан и запущен (порт 6333, том qdrant_data).": "Qdrant container created and started (port 6333, qdrant_data volume).",
  "Неизвестная модель": "Unknown model",
  "opencode.json не найден — укажи путь к нему вручную": "opencode.json not found — specify its path manually",
  ", opencode перезапущен": ", opencode restarted",
  "opencode уже запущен": "opencode is already running",
  "OpenCode.exe не найден — установи opencode": "OpenCode.exe not found — install opencode",
  "opencode запущен.": "opencode started.",
  "Установлена последняя версия.": "You have the latest version.",
  "Есть новая версия ({behind} коммитов), но есть незакоммиченные правки — обнови вручную.": "A new version is available ({behind} commits), but you have uncommitted changes — update manually.",
  "Есть новая версия ({behind}), но у тебя {ahead} своих коммитов — слей вручную.": "A new version is available ({behind}), but you have {ahead} local commits — merge manually.",
  "Доступно обновление: {behind} коммитов.": "Update available: {behind} commits.",
  "Не удалось обновить: {error}": "Update failed: {error}",
  "Обновлено до v{version}": "Updated to v{version}",
  ", зависимости установлены": ", dependencies installed",
  "Перезапусти консоль (start.bat), чтобы всё подхватилось.": "Restart the console (start.bat) to pick everything up.",
  "Изменения подхватятся сами.": "Changes will apply automatically.",
  "Не удалось проверить обновления: {error}": "Could not check for updates: {error}",
  "ответ за {ms} мс": "answered in {ms} ms",
  "файла ещё нет — будет создан: {path}": "no file yet — it will be created: {path}",
  "запись есть: {path}": "entry present: {path}",
  "запись есть, но путь другой: {command}": "entry present but the path differs: {command}",
  "записи raghive нет": "no raghive entry",
  "(другие MCP: {list})": "(other MCP: {list})",
  "не удалось прочитать {path}: {error}": "failed to read {path}: {error}",
  "версия {v}": "version {v}",
  "отвечает {url} (v{version})": "responding at {url} (v{version})",
  "не отвечает {url}": "not responding at {url}",
  "не отвечает {url}: {error}": "not responding at {url}: {error}",
  "отвечает, моделей: {n}": "responding, models: {n}",
  "источников: {n}": "sources: {n}",
  "коллекции «{name}» нет": "collection “{name}” does not exist",
  "процессов: {n}": "processes: {n}",
  "Скачиваю": "Downloading",
  "Готово, запускаю установщик:": "Done, launching the installer:",
  "Скачиваю установщик в фоне и открою его окна. Прогресс и ошибки: {log}": "Downloading the installer in the background and opening its windows. Progress and errors: {log}",
  "Скачивание {model} пошло в фоне. Прогресс: {log}. Когда закончится, модель появится в проверке выше.": "Downloading {model} in the background. Progress: {log}. When it finishes, the model appears in the check above.",
  "MCP-сервер записан в {path}": "MCP server written to {path}",
  "Неизвестное действие: {action}": "Unknown action: {action}",
  "Настройки изменены": "Settings changed",
  "opencode подхватит их при следующем запросе. Если что-то не применилось — перезапусти его (текущая сессия закроется и откроется снова).": "opencode picks them up on the next request. If something did not apply, restart it (the current session closes and reopens).",
  "Сессия закроется. Точно?": "The session will close. Sure?",
  "Да, перезапустить": "Yes, restart",
  "Перезапустить opencode": "Restart opencode",
  "opencode перезапущен": "opencode restarted",
  "Чтобы opencode точно подхватил изменения из этого блока, его нужно перезапустить (сессия откроется снова)": "For opencode to pick up the changes from this block for sure, restart it (the session will reopen)",
  "Перейти в индексацию": "Go to indexing",
  "Изменения применятся после новой индексации: перейди туда и запусти её (opencode при индексации закроется и откроется сам)": "Changes apply after a new indexing: go there and start it (opencode closes and reopens itself during indexing)",
  "Проверка эмбеддера": "Checking the embedder",
  "Проверка Qdrant": "Checking Qdrant",
  "Старые точки и манифест очищены": "Old points and manifest cleared",
  "Чистка кэша OpenCodeRAG отключена в настройках — пропускаю": "OpenCodeRAG cache cleanup is off in settings — skipping",
  "Обход папок": "Walking folders",
  "Остановлено пользователем — прогресс сохранён": "Stopped by the user — progress saved",
  "Очистка удалённых": "Cleaning deleted",
  "Сохранение": "Saving",
  "Индексация уже идёт — дождитесь завершения.": "Indexing is already running — wait for it to finish.",
  "ПОЛНАЯ ПЕРЕСБОРКА + чистка кэша OpenCodeRAG": "FULL REBUILD + OpenCodeRAG cache cleanup",
  "… запрошена остановка (завершится после текущего файла)": "… stop requested (finishes after the current file)",
  "Размерность ещё неизвестна — сначала вызовите probeDim()": "Dimension unknown yet — call probeDim() first",
  "Размерность API ещё неизвестна — сначала вызовите probeDim()": "API dimension unknown yet — call probeDim() first",
  "Не задан API-ключ (вкладка «Эмбеддер»)": "No API key set (the “Embedder” tab)",
  "Импорт отменён": "Import cancelled",
  "это не JSON": "this is not JSON",
  "незнакомый формат: ждём raghive-chunks или массив chunks.json": "unrecognized format: expected raghive-chunks or a chunks.json array",
  "в файле нет кусков": "the file has no chunks",
  "все куски пустые": "all chunks are empty",
  "векторы разной размерности": "vectors have different dimensions",
  "Не задано имя новой коллекции": "The new collection name is not set",
  "Не выбрана ни одна существующая коллекция": "No existing collection selected",
  "Не удалось определить размерность векторов": "Could not determine the vector dimension",
  "Импорт уже идёт — дождись его или отмени.": "An import is already running — wait or cancel it.",
  "=== Запуск импорта ===": "=== Import started ===",
  "Подготовка": "Preparing",
  "Векторизация": "Vectorizing",
  "Заливка в Qdrant": "Uploading to Qdrant",
  "Нет папок-источников — следить не за чем.": "No source folders — nothing to watch.",
  "=== Автоиндексация: по расписанию ===": "=== Auto-indexing: on schedule ===",
  "Эмбеддер: {provider} / {model}": "Embedder: {provider} / {model}",
  "Размерность векторов: {dim}": "Vector dimension: {dim}",
  "Эмбеддер недоступен: {error}.": "Embedder unavailable: {error}.",
  "Qdrant не отвечает на {url}. Подними контейнер: docker start qdrant": "Qdrant is not responding at {url}. Start the container: docker start qdrant",
  "Qdrant {version} отвечает": "Qdrant {version} is responding",
  "Коллекции «{name}» нет — создаю под dim={dim}": "Collection “{name}” does not exist — creating it for dim={dim}",
  "Коллекция «{name}» создана под dim={have}, а выбранный эмбеддер даёт dim={wanted}.": "Collection “{name}” was created for dim={have}, but the selected embedder gives dim={wanted}.",
  "Сменишь модель — коллекцию нужно пересоздать (кнопка в «Настройках»): векторы разных моделей несовместимы.": "If you change the model, recreate the collection (button in “Settings”): vectors from different models are incompatible.",
  "Коллекция «{name}»: {count} точек, dim={dim}": "Collection “{name}”: {count} points, dim={dim}",
  "Полная пересборка: удаляю все точки коллекции…": "Full rebuild: deleting all points in the collection…",
  "Удаляю кэш OpenCodeRAG (wiki/rag_db), чтобы не осталось фантомных знаний…": "Deleting the OpenCodeRAG cache (wiki/rag_db) so no phantom knowledge remains…",
  "- кэш удалён: {path}": "- cache deleted: {path}",
  "· кэш уже отсутствует: {path}": "· cache already absent: {path}",
  "! не удалось удалить {path}: {error}": "! failed to delete {path}: {error}",
  "Источник {path}: найдено {n} файлов": "Source {path}: {n} files found",
  "· {file}: пустой текст, пропущен": "· {file}: empty text, skipped",
  "{file} ({done}/{total} кусков)": "{file} ({done}/{total} chunks)",
  "+ {file}: {n} кусков": "+ {file}: {n} chunks",
  "- {path}: удалён из базы": "- {path}: removed from the base",
  "Готово за {sec}с: обновлено {updated}, пропущено {skipped}, удалено {deleted}, кусков залито {chunks}": "Done in {sec}s: updated {updated}, skipped {skipped}, deleted {deleted}, chunks uploaded {chunks}",
  "=== Запуск индексации ({mode}) ===": "=== Indexing started ({mode}) ===",
  "ФАТАЛЬНО: {error}": "FATAL: {error}",
  "opencode снова запущен: {paths}": "opencode relaunched: {paths}",
  "! не удалось открыть opencode: {error}": "! failed to open opencode: {error}",
  "HTTP {status} от {url}: {text}": "HTTP {status} from {url}: {text}",
  "Таймаут запроса к {url}": "Request to {url} timed out",
  "Не удалось связаться с {url}: {reason}": "Could not reach {url}: {reason}",
  "Сервер вернул неожиданный формат: {data}": "The server returned an unexpected format: {data}",
  "Ollama вернула неожиданный формат ответа: {data}": "Ollama returned an unexpected response format: {data}",
  "API вернул неожиданный формат: {data}": "The API returned an unexpected format: {data}",
  "Неизвестный провайдер: {provider}": "Unknown provider: {provider}",
  "версия формата {version} не поддерживается": "format version {version} is not supported",
  "Коллекция «{name}» уже существует — выбери другое имя или отметь её среди существующих": "Collection “{name}” already exists — pick another name or tick it among the existing ones",
  "размерность векторов {dim} не совпадает ни с одной целевой коллекцией": "vector dimension {dim} does not match any target collection",
  "Готово: точек {points}, файлов {files}, ошибок {errors}": "Done: {points} points, {files} files, {errors} errors",
  "Вотчер ({path}): {error}": "Watcher ({path}): {error}",
  "Не удалось следить за {path}: {error}": "Could not watch {path}: {error}",
  "=== Автоиндексация: изменилось файлов/событий: {n} ===": "=== Auto-indexing: files/events changed: {n} ===",
  "Неизвестное действие": "Unknown action",
  "Не указана папка для копии": "No folder specified for the copy",
  "Не задан API-ключ": "No API key set",
  "проверка связи": "connectivity check",
  "Не указана папка для экспорта": "No folder specified for export",
  "Нативный проводник доступен только на Windows": "The native file dialog is available on Windows only",
  "type должен быть folder или file": "type must be folder or file",
  "Не задан API-ключ — введи его на вкладке «Эмбеддер» и нажми «Проверить».": "No API key set — enter it on the “Embedder” tab and press “Test”.",
  "Не выбран ни один файл": "No file selected",
  "Сейчас идёт индексация — дождись её окончания и повтори импорт.": "Indexing is running now — wait for it to finish and retry the import.",
  "Ни один файл не удалось разобрать": "None of the files could be parsed",
  " (закрыть и открыть после) или ": " (close and reopen afterwards) or ",
  "Не выбрана ни одна папка. Добавь источник на вкладке «Источники».": "No folder selected. Add a source on the “Sources” tab.",
  "opencode запущен — закрой его перед индексацией или разреши закрыть.": "opencode is running — close it before indexing or allow closing it.",
  "Не удалось закрыть opencode: ": "Failed to close opencode: ",
  "Открытие проводника доступно только на Windows": "Opening Explorer is available on Windows only",
  "Не указан путь": "No path specified",
  "opencode открыт": "opencode launched",
  "opencode выведен поверх окон": "opencode brought to the front",
  "Не удалось вывести opencode: он не запущен или окно не найдено": "Could not bring opencode forward: it is not running or no window was found",
  "OpenCode.exe не найден": "OpenCode.exe not found",
  "action должен быть open или focus": "action must be open, focus or restart",
  "Пустой запрос": "Empty query",
  "Не передан источник": "No source given",
  "(без расширения)": "(no extension)",
  "коллекции": "of the collection",
  "Манифест индексации тоже сбросится, потом все файлы проиндексируются заново — это может занять время.": "The indexing manifest is reset too, then all files are indexed again — this may take a while.",
  "Не удалось проверить кэш OpenCodeRAG:": "Failed to check the OpenCodeRAG cache:",
  "Если закрыть сейчас,": "If you close it now,",
  "Удалено исчезнувших файлов:": "Deleted vanished files:",
  "Кэш OpenCodeRAG: удалено папок {removed}, уже отсутствовало {absent}": "OpenCodeRAG cache: {removed} folders deleted, {absent} already absent",
  "Ошибки по {n} файлам:": "Errors in {n} files:",
  " · из «{name}»": " · from “{name}”",
  "· ошибка:": "· error:",
  "Размер куска, токенов": "Chunk size, tokens",
  "Перекрытие, токенов": "Overlap, tokens",
  "Длина одного куска текста в токенах": "Length of one text chunk in tokens",
  "Сколько токенов соседние куски делят между собой, чтобы не рвать смысл на границе": "How many tokens adjacent chunks share so meaning is not torn at the boundary",
  "Оценка: 1 русское слово ≈ 2–4 токена": "Estimate: 1 English word ≈ 1–2 tokens",
  "Доступ для ИИ действует ТОЛЬКО на opencode: выключенную коллекцию агент искать не сможет. Это не удаление. Удалить можно только коллекции, созданные RAGHive или импортированные через неё; для старых коллекций это определяется ПРИБЛИЗИТЕЛЬНО по структуре данных.": "AI access applies to opencode ONLY: the agent cannot search a disabled collection. This is not deletion. You can delete only collections created by RAGHive or imported through it; for older collections this is determined APPROXIMATELY from the data structure.",
  "активная": "active",
  "≈ наша": "≈ ours",
  "Приблизительно определено, что коллекция наша (по структуре данных). Удаление необратимо.": "Approximately identified as ours (from the data structure). Deletion is irreversible.",
  "Доступ ИИ (opencode) к этой коллекции. Это не удаление: данные остаются на месте.": "AI (opencode) access to this collection. This is not deletion: the data stays.",
  "Доступ ИИ": "AI access",
  "Да, удалить": "Yes, delete",
  "Приблизительно определено, что коллекция наша. Удаление необратимо.": "Approximately identified as ours. Deletion is irreversible.",
  "Удалить коллекцию (необратимо)": "Delete the collection (irreversible)",
  "Удалить коллекцию": "Delete the collection",
  "Не указано имя коллекции": "Collection name not specified",
  "Это активная коллекция. Сначала выбери другую в «Настройках».": "This is the active collection. Pick another one in “Settings” first.",
  "Эту коллекцию создала не RAGHive — удалять её отсюда нельзя.": "This collection was not created by RAGHive — it cannot be deleted here.",
  "Коллекция «{name}» отключена для ИИ в RAGHive.": "Collection “{name}” is disabled for AI in RAGHive.",
  "Скачивание модели Ollama": "Downloading the Ollama model",
  "Скачивание установщика": "Downloading the installer",
  "Идёт скачивание…": "Downloading…",
  "Недопустимое имя модели": "Invalid model name",
  "своя модель, например bge-m3": "custom model, e.g. bge-m3",
  "Любая модель из библиотеки Ollama: введи имя и нажми «Скачать»": "Any model from the Ollama library: type a name and press “Download”",
  "Скачать": "Download",
  "Закрыть прогресс": "Dismiss progress",
  "Режим нарезки": "Chunking mode",
  "Равномерное окно по размеру куска": "Even window by chunk size",
  "Окно (равномерно)": "Window (even)",
  "Один абзац = один кусок; мелкие абзацы клеятся, огромные режутся по лимиту": "One paragraph = one chunk; small ones merge, huge ones are split by the limit",
  "По абзацам": "By paragraphs",
  "Минимум слов в абзаце": "Minimum words per paragraph",
  "Абзац короче этого числа слов приклеится к следующему, а не станет отдельным куском": "A paragraph shorter than this merges into the next one instead of becoming its own chunk",
  "Мелкие абзацы не выбрасываются, а склеиваются со следующим.": "Small paragraphs are not dropped; they merge into the next one.",
  "Ограничивать огромный абзац": "Limit huge paragraphs",
  "Если абзац больше размера куска, он режется по словам, остаток переносится дальше": "If a paragraph exceeds the chunk size, it is split by words and the remainder carries over",
  "включено": "on",
  "Абзац длиннее размера куска будет порезан, остаток не потеряется.": "A paragraph longer than the chunk size is split; the remainder is not lost.",
  "Сначала установи и запусти Ollama": "Install and start Ollama first",
  "<папка проекта>\\\\.opencode\\\\wiki": "<project folder>\\\\.opencode\\\\wiki",
  "<папка проекта>\\\\.opencode\\\\rag_db": "<project folder>\\\\.opencode\\\\rag_db",
  "C:\\\\Users\\\\<имя>\\\\Documents\\\\<проект>\\\\.opencode\\\\wiki": "C:\\\\Users\\\\<name>\\\\Documents\\\\<project>\\\\.opencode\\\\wiki",
  "D:\\\\проекты\\\\<проект>\\\\.opencode\\\\rag_db": "D:\\\\projects\\\\<project>\\\\.opencode\\\\rag_db",
  "C:\\\\Users\\\\<имя>\\\\.config\\\\opencode": "C:\\\\Users\\\\<name>\\\\.config\\\\opencode",
  "или путь на диске: D:\\\\backup\\\\lora_exp_1.json": "or a path on disk: D:\\\\backup\\\\lora_exp_1.json",
  "Например: node_modules, .git, tmp": "For example: node_modules, .git, tmp",
  "Посчитать файлы": "Count files",
  "Быстрее всего: только векторы.": "Fastest: vectors only.",
};
