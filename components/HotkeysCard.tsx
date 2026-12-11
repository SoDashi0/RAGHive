// =============================================================================
// components/HotkeysCard.tsx - the keyboard shortcut card (Overview).
//
// Every action can be reassigned: click its combination, then press a new one.
// Esc cancels. A combination is unique: if another action had it, it is taken
// away from that one. "Reset" restores the defaults.
// =============================================================================

"use client";

import { t } from "@/lib/i18n";

import { useEffect, useState } from "react";
import {
  comboFromEvent,
  comboLabel,
  defaultHotkeys,
  HOTKEY_ACTIONS,
} from "../lib/hotkeys";

export function HotkeysCard({
  hotkeys,
  onChange,
}: {
  hotkeys: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}) {
  /** The action whose combination is being captured. */
  const [recording, setRecording] = useState<string | null>(null);

  useEffect(() => {
    if (!recording) return;
    function onKey(e: KeyboardEvent) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecording(null);
        return;
      }
      // A modifier without a main key does not count.
      if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;
      const combo = comboFromEvent(e);
      const next: Record<string, string> = {};
      for (const [id, value] of Object.entries(hotkeys)) {
        next[id] = value === combo ? "" : value; // отбираем у других
      }
      next[recording!] = combo;
      onChange(next);
      setRecording(null);
    }
    // capture: intercept before the global hotkey handler.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, hotkeys, onChange]);

  return (
    <div className="card">
      <div className="row between" style={{ marginBottom: 8 }}>
        <h3 className="card-title" style={{ marginBottom: 0 }}>
          {t("Горячие клавиши")}
        </h3>
        <button
          className="btn small"
          title={t("Вернуть комбинации по умолчанию")}
          onClick={() => onChange(defaultHotkeys())}
        >
          {t("Сбросить")}
        </button>
      </div>
      <p className="hint" style={{ marginTop: 0 }}>
        {t("Нажми на комбинацию и введи новую. Esc — отмена. Одна комбинация = одно действие.")}
      </p>
      {HOTKEY_ACTIONS.map((action) => (
        <div
          key={action.id}
          className="row between"
          style={{ padding: "5px 0", borderBottom: "1px solid var(--border-soft)" }}
        >
          <span className="small">{t(action.label)}</span>
          <button
            className={`btn small ${recording === action.id ? "primary" : ""}`}
            title={t("Назначить комбинацию")}
            onClick={() => setRecording(recording === action.id ? null : action.id)}
          >
            {recording === action.id ? t("нажми клавиши…") : comboLabel(hotkeys[action.id])}
          </button>
        </div>
      ))}
    </div>
  );
}
