// =============================================================================
// components/Sidebar.tsx — боковое меню навигации.
//
// * статичное (sticky, не уезжает при скроллинге страницы);
// * вкладки блоками с иконками, у активной снизу светящийся золотой градиент;
// * клик по логотипу-соте сворачивает/разворачивает меню (состояние запоминается
//   в localStorage), в свёрнутом виде остаются только иконки;
// * внизу — версия и кнопка обновления (VersionBadge).
// =============================================================================

"use client";

import { useEffect, useState } from "react";
import { VersionBadge } from "./VersionBadge";

/** Все вкладки приложения (порядок = порядок в меню). */
export const TABS = [
  { id: "setup", label: "Начало" },
  { id: "overview", label: "Обзор" },
  { id: "sources", label: "Источники" },
  { id: "embeddings", label: "Эмбеддер" },
  { id: "indexing", label: "Индексация" },
  { id: "auto", label: "Авто" },
  { id: "search", label: "Поиск" },
  { id: "settings", label: "Настройки" },
] as const;

export type TabId = (typeof TABS)[number]["id"];

/** Иконка-сота с буквой R (та же, что favicon). */
function HiveIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 64 64" aria-hidden="true" style={{ flex: "none" }}>
      <polygon
        points="32,7 53,19.5 53,44.5 32,57 11,44.5 11,19.5"
        fill="none"
        stroke="var(--gold)"
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <text
        x="32"
        y="42"
        textAnchor="middle"
        fontSize="24"
        fontWeight="700"
        fill="var(--gold-2)"
        fontFamily="Segoe UI, Arial, sans-serif"
      >
        R
      </text>
    </svg>
  );
}

/** Линейные иконки вкладок в одном стиле. */
function TabIcon({ id }: { id: TabId }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (id) {
    case "setup": // флажок старта
      return (
        <svg {...common}>
          <path d="M5 21V4" />
          <path d="M5 4h12l-2.5 4.5L17 13H5" />
        </svg>
      );
    case "overview": // спидометр
      return (
        <svg {...common}>
          <path d="M4 15a8 8 0 1 1 16 0" />
          <path d="M12 15l3.5-3.5" />
          <circle cx="12" cy="15" r="1.2" />
        </svg>
      );
    case "sources": // папка
      return (
        <svg {...common}>
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </svg>
      );
    case "embeddings": // чип
      return (
        <svg {...common}>
          <rect x="7" y="7" width="10" height="10" rx="2" />
          <path d="M9 3v2M15 3v2M9 19v2M15 19v2M3 9h2M3 15h2M19 9h2M19 15h2" />
        </svg>
      );
    case "indexing": // база данных
      return (
        <svg {...common}>
          <ellipse cx="12" cy="6" rx="7" ry="3" />
          <path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" />
          <path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" />
        </svg>
      );
    case "auto": // часы
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 8v4l3 2" />
        </svg>
      );
    case "search": // лупа
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="6" />
          <path d="M20 20l-4-4" />
        </svg>
      );
    case "settings": // ползунки
      return (
        <svg {...common}>
          <path d="M4 6h16M4 12h16M4 18h16" />
          <circle cx="9" cy="6" r="1.8" fill="var(--panel)" />
          <circle cx="15" cy="12" r="1.8" fill="var(--panel)" />
          <circle cx="7" cy="18" r="1.8" fill="var(--panel)" />
        </svg>
      );
  }
}

/** Иконка солнца (светлая тема). */
function SunIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  );
}

/** Иконка луны (тёмная тема). */
function MoonIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
    </svg>
  );
}

export function Sidebar({ tab, onSelect }: { tab: string; onSelect: (id: string) => void }) {
  const [collapsed, setCollapsed] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  // Свёрнутость запоминаем между запусками страницы.
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("raghive:sidebar") === "collapsed");
    } catch {
      // localStorage может быть недоступен — не критично.
    }
  }, []);

  // Тема: читаем сохранённую и применяем к <html> (data-theme).
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem("raghive:theme");
    } catch {
      // не критично
    }
    const initial = saved === "light" ? "light" : "dark";
    setTheme(initial);
    document.documentElement.dataset.theme = initial;
  }, []);

  function toggleTheme() {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      // Плавная смена темы: на полсекунды включаем цветовые переходы у всего.
      document.documentElement.classList.add("theme-transition");
      window.setTimeout(
        () => document.documentElement.classList.remove("theme-transition"),
        500,
      );
      document.documentElement.dataset.theme = next;
      try {
        localStorage.setItem("raghive:theme", next);
      } catch {
        // не критично
      }
      return next;
    });
  }

  function toggle() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("raghive:sidebar", next ? "collapsed" : "expanded");
      } catch {
        // не критично
      }
      return next;
    });
  }

  return (
    <aside className={`sidebar ${collapsed ? "collapsed" : ""}`}>
      {/* --- Шапка: сота + название, клик сворачивает --- */}
      <div className="sidebar-head">
        <button
          className="sidebar-logo"
          onClick={toggle}
          title={collapsed ? "Развернуть меню" : "Свернуть меню"}
          aria-label="Свернуть или развернуть меню"
        >
          <HiveIcon />
          <span className="sidebar-title">RAGHive</span>
        </button>
        <div className="sidebar-subtitle">Qdrant · MCP · opencode</div>
      </div>

      {/* --- Вкладки --- */}
      <nav className="sidebar-nav">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`nav-item ${tab === t.id ? "active" : ""}`}
            onClick={() => onSelect(t.id)}
            title={collapsed ? t.label : undefined}
          >
            <span className="nav-icon">
              <TabIcon id={t.id} />
            </span>
            <span className="nav-label">{t.label}</span>
          </button>
        ))}

        {/* Переключатель темы — под «Настройками».
            В свёрнутом меню остаётся только иконка солнца/луны. */}
        <button
          className="theme-row"
          onClick={toggleTheme}
          title={theme === "dark" ? "Включить светлую тему" : "Включить тёмную тему"}
          aria-pressed={theme === "light"}
        >
          <span className="nav-icon">{theme === "dark" ? <MoonIcon /> : <SunIcon />}</span>
          <span className="nav-label">Тема</span>
          {/* Стеклянный тумблер как на референсе: вдавленная пилюля + монетка.
              Кликабельна вся строка, а не только кружок. */}
          <span
            className="glass-toggle"
            data-on={theme === "light" ? "on" : "off"}
            aria-hidden="true"
          >
            <span className="glass-dot" />
            <span className="glass-coin">
              {theme === "dark" ? <MoonIcon size={12} /> : <SunIcon size={12} />}
            </span>
          </span>
        </button>
      </nav>

      {/* --- Низ: версия и обновление --- */}
      <div className="sidebar-foot">
        <VersionBadge compact={collapsed} />
      </div>
    </aside>
  );
}
