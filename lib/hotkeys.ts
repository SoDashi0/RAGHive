// =============================================================================
// lib/hotkeys.ts - keyboard shortcuts (configured in Overview).
//
// A combination is stored as a string like "Alt+Digit1" / "Ctrl+KeyK" (e.code,
// so it does not depend on the keyboard layout). Settings live in the browser's
// localStorage: they are a UI preference, not a server setting.
// =============================================================================

export interface HotkeyAction {
  id: string;
  label: string;
  defaultCombo: string;
}

/** What can be assigned. tab:<id> switches the tab. */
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

/** Default combinations. */
export function defaultHotkeys(): Record<string, string> {
  return Object.fromEntries(HOTKEY_ACTIONS.map((a) => [a.id, a.defaultCombo]));
}

/** Read the assigned combinations (defaults fill in new actions). */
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
    // localStorage unavailable or junk - fall back to the defaults.
  }
  return defaults;
}

/** Save the combinations. */
export function saveHotkeys(map: Record<string, string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // not critical
  }
}

/** Keyboard event -> combination string (e.g. "Ctrl+Shift+KeyK"). */
export function comboFromEvent(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Meta");
  parts.push(e.code || e.key);
  return parts.join("+");
}

/** Pretty combination label: "Alt+Digit1" -> "Alt + 1". */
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
