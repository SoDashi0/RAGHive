// =============================================================================
// components/LogDock.tsx — терминал лога, который виден на ВСЕХ вкладках.
//
// Живёт в общем каркасе страницы (app/page.tsx), поэтому не пропадает при
// переключении вкладок. Внутри: фильтры (тип строки, поиск, автоскролл)
// и сам скроллящийся терминал на всю оставшуюся высоту.
// =============================================================================

"use client";

import { useEffect, useRef, useState } from "react";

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

  // Автоскролл вниз, если включён.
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
          Лог
        </h3>
        <span className="hint">
          {filtered.length} из {log.length}
        </span>
      </div>

      <div className="row" style={{ flexWrap: "wrap", marginBottom: 8 }}>
        <select
          className="input"
          style={{ width: 130 }}
          title="Фильтр по типу строки"
          value={level}
          onChange={(e) => setLevel(e.target.value as typeof level)}
        >
          <option value="all">Все строки</option>
          <option value="ok">Успех (+)</option>
          <option value="err">Ошибки (!)</option>
          <option value="warn">Предупреждения (−)</option>
          <option value="info">Инфо</option>
        </select>
        <input
          className="input"
          style={{ flex: 1, minWidth: 100 }}
          title="Показать только строки с этим текстом"
          placeholder="Поиск по логу…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <label
          className="check-row"
          style={{ padding: 0, whiteSpace: "nowrap" }}
          title="Прокручивать лог вниз автоматически"
        >
          <input
            type="checkbox"
            checked={autoScroll}
            onChange={(e) => setAutoScroll(e.target.checked)}
          />
          автоскролл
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
                        : line.startsWith("===") || line.startsWith("Готово")
                          ? "log-gold"
                          : undefined
                }
              >
                {line}
              </div>
            ))
          : log.length
            ? "Под фильтр ничего не попало."
            : "Лог появится здесь после запуска индексации."}
      </div>
    </aside>
  );
}
