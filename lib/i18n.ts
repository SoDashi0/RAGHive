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

export type Lang = "ru" | "en";

/** Доступные языки (выпадающий список в «Настройках»). */
export const LANGS: { id: Lang; label: string }[] = [
  { id: "ru", label: "Русский" },
  { id: "en", label: "English" },
];

/** Текущий язык (по умолчанию английский). */
let current: Lang = "en";

export function getLang(): Lang {
  return current;
}

export function setLang(lang: Lang): void {
  current = lang;
}

/** Перевод фразы: для ru возвращаем как есть, для en — из словаря. */
export function t(text: string, vars?: Record<string, string | number>): string {
  let out = current === "ru" ? text : (EN[text] ?? text);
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
const EN: Record<string, string> = {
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
};
