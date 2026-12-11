// =============================================================================
// components/LogDock.tsx - the log terminal visible on EVERY tab.
//
// It lives in the shared page shell (app/page.tsx), so it survives tab switches.
// Inside: filters (line type, search, auto-scroll) and the scrolling terminal
// filling the remaining height.
// =============================================================================

"use client";

import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";

export function LogDock({
  log,
  width,
  marginRight,
}: {
  log: string[];
  width: number;
  marginRight: number;
}) {
  const [level, setLevel] = useState<"all" | "ok" | "err" | "warn" | "info">("all");
  const [text, setText] = useState("");
  const [autoScroll, setAutoScroll] = useState(true);
  const terminalRef = useRef<HTMLDivElement>(null);

  // Auto-scroll down when enabled.
  useEffect(() => {
    if (autoScroll && terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [log.length, autoScroll, level, text]);

  const filtered = log.filter((line) => {
    if (text && !line.toLowerCase().includes(text.toLowerCase())) return false;
    if (level === "all") return true;
    const kind = line.startsWith("+")
      ? "ok"
      : line.startsWith("!")
        ? "err"
        : line.startsWith("-")
          ? "warn"
          : "info";
    return kind === level;
  });

  return (
    <aside className="log-dock" style={{ width, marginRight }}>
      <div className="row between" style={{ marginBottom: 8 }}>
        <h3 className="card-title" style={{ marginBottom: 0 }}>
          {t("Лог")}
        </h3>
        <span className="hint">
          {filtered.length} {t("из")} {log.length}
        </span>
      </div>

      <div className="row" style={{ flexWrap: "wrap", marginBottom: 8 }}>
        <select
          className="input"
          style={{ width: 130 }}
          title={t("Фильтр по типу строки")}
          value={level}
          onChange={(e) => setLevel(e.target.value as typeof level)}
        >
          <option value="all">{t("Все строки")}</option>
          <option value="ok">{t("Успех (+)")}</option>
          <option value="err">{t("Ошибки (!)")}</option>
          <option value="warn">{t("Предупреждения (−)")}</option>
          <option value="info">{t("Инфо")}</option>
        </select>
        <input
          className="input"
          style={{ flex: 1, minWidth: 100 }}
          title={t("Показать только строки с этим текстом")}
          placeholder={t("Поиск по логу…")}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <label
          className="check-row"
          style={{ padding: 0, whiteSpace: "nowrap" }}
          title={t("Прокручивать лог вниз автоматически")}
        >
          <input
            type="checkbox"
            checked={autoScroll}
            onChange={(e) => setAutoScroll(e.target.checked)}
          />
          {t("автоскролл")}
        </label>
      </div>

      <div className="terminal log-dock-terminal" id="index-log" ref={terminalRef}>
        {filtered.length
          ? filtered.map((line, i) => (
              <div
                key={i}
                className={
                  line.startsWith("+")
                    ? "log-ok"
                    : line.startsWith("!")
                      ? "log-err"
                      : line.startsWith("-")
                        ? "log-warn"
                        : line.startsWith("===") || line.startsWith("Готово") || line.startsWith("Done")
                          ? "log-gold"
                          : undefined
                }
              >
                {line}
              </div>
            ))
          : log.length
            ? t("Под фильтр ничего не попало.")
            : t("Лог появится здесь после запуска индексации.")}
      </div>
    </aside>
  );
}
