// =============================================================================
// lib/hotkeys.ts — горячие клавиши (настраиваются в «Обзоре»).
//
// Комбинация хранится строкой вида "Alt+Digit1" / "Ctrl+KeyK" (e.code, чтобы
// не зависеть от раскладки). Настройки живут в localStorage браузера: это
// удобство интерфейса, а не параметр сервера.
// =============================================================================

export interface HotkeyAction {
  id: string;
  label: string;
  defaultCombo: string;
}

/** Что можно назначить. tab:<id> переключает вкладку. */
export const HOTKEY_ACTIONS: HotkeyAction[] = [
  { id: "tab:setup", label: "Вкладка «Начало»", defaultCombo: "Alt+Digit1" },
  { id: "tab:overview", label: "Вкладка «Обзор»", defaultCombo: "Alt+Digit2" },
  { id: "tab:sources", label: "Вкладка «Источники»", defaultCombo: "Alt+Digit3" },
  { id: "tab:embeddings", label: "Вкладка «Эмбеддер»", defaultCombo: "Alt+Digit4" },
  { id: "tab:indexing", label: "Вкладка «Индексация»", defaultCombo: "Alt+Digit5" },
  { id: "tab:search", label: "Вкладка «Поиск»", defaultCombo: "Alt+Digit6" },
  { id: "tab:settings", label: "Вкладка «Настройки»", defaultCombo: "Alt+Digit7" },
  { id: "search-focus", label: "Фокус на поле поиска", defaultCombo: "Ctrl+KeyK" },
];

const STORAGE_KEY = "raghive:hotkeys";

/** Комбинации по умолчанию. */
export function defaultHotkeys(): Record<string, string> {
  return Object.fromEntries(HOTKEY_ACTIONS.map((a) => [a.id, a.defaultCombo]));
}

/** Прочитать назначенные комбинации (с дефолтами для новых действий). */
export function loadHotkeys(): Record<string, string> {
  const defaults = defaultHotkeys();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    if (parsed && typeof parsed === "object") {
      for (const [id, combo] of Object.entries(parsed)) {
        if (id in defaults && typeof combo === "string") defaults[id] = combo;
      }
    }
  } catch {
    // localStorage недоступен или мусор — работаем с дефолтами.
  }
  return defaults;
}

/** Сохранить комбинации. */
export function saveHotkeys(map: Record<string, string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // не критично
  }
}

/** Событие клавиатуры -> строка комбинации (например "Ctrl+Shift+KeyK"). */
export function comboFromEvent(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Meta");
  parts.push(e.code || e.key);
  return parts.join("+");
}

/** Красивая подпись комбинации: "Alt+Digit1" -> "Alt + 1". */
export function comboLabel(combo: string): string {
  if (!combo) return "—";
  return combo
    .split("+")
    .map((part) => {
      if (["Ctrl", "Alt", "Shift", "Meta"].includes(part)) return part;
      return part
        .replace(/^Digit/, "")
        .replace(/^Key/, "")
        .replace(/^Numpad/, "Num ")
        .replace(/^Arrow/, "");
    })
    .join(" + ");
}
