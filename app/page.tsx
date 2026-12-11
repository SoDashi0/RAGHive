// =============================================================================
// app/page.tsx - the application shell: header, status badges, tabs.
//
// Data and the shared polling live here; tabs are dumb components that
// receive props. That keeps development simple: a new tab = a new file in
// components/tabs plus one line in TABS (components/Sidebar.tsx).
// =============================================================================

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CollectionResponse,
  ConfigResponse,
  HealthResponse,
  StatusResponse,
  fetchJson,
} from "@/components/lib-client";
import { OverviewTab } from "@/components/tabs/OverviewTab";
import { SetupTab } from "@/components/tabs/SetupTab";
import { SourcesTab } from "@/components/tabs/SourcesTab";
import { EmbeddingsTab } from "@/components/tabs/EmbeddingsTab";
import { IndexingTab } from "@/components/tabs/IndexingTab";
import { SearchTab } from "@/components/tabs/SearchTab";
import { SettingsTab } from "@/components/tabs/SettingsTab";
import { ImportProgress } from "@/components/ImportProgress";
import { LogDock } from "@/components/LogDock";
import { Sidebar } from "@/components/Sidebar";
import { comboFromEvent, loadHotkeys, saveHotkeys } from "@/lib/hotkeys";
import { t } from "@/lib/i18n";

/**
 * A thin drag handle (gaps, log width).
 * invert is used when the handle sits on the right: the value grows as you move left.
 */
function DragHandle({
  className,
  title,
  value,
  min,
  max,
  invert = false,
  onChange,
  onCommit,
}: {
  className?: string;
  title: string;
  value: number;
  min: number;
  max: number;
  invert?: boolean;
  onChange: (value: number) => void;
  onCommit?: () => void;
}) {
  const start = useRef<{ x: number; value: number } | null>(null);
  return (
    <div
      className={`drag-handle ${className ?? ""}`}
      title={title}
      onPointerDown={(e) => {
        start.current = { x: e.clientX, value };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const dx = (e.clientX - start.current.x) * (invert ? -1 : 1);
        onChange(Math.min(max, Math.max(min, start.current.value + dx)));
      }}
      onPointerUp={() => {
        start.current = null;
        onCommit?.();
      }}
    />
  );
}

export default function Home() {
  const [tab, setTab] = useState<string>("overview");
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [collection, setCollection] = useState<CollectionResponse | null>(null);
  /** opencode action error (brief, next to the badges). */
  const [openCodeError, setOpenCodeError] = useState<string | null>(null);

  /** Re-read the config and health. Called by tabs after changes. */
  const reload = useCallback(() => {
    void fetchJson<ConfigResponse>("/api/config").then(setConfig).catch(() => undefined);
    void fetchJson<HealthResponse>("/api/health").then(setHealth).catch(() => undefined);
    void fetchJson<CollectionResponse>("/api/collection").then(setCollection).catch(() => undefined);
  }, []);

  /** Indexing status polling: frequent while running, rare when idle. */
  const reloadStatus = useCallback(() => {
    void fetchJson<StatusResponse>("/api/index/status").then(setStatus).catch(() => undefined);
  }, []);

  useEffect(() => {
    reload();
    reloadStatus();
  }, [reload, reloadStatus]);

  // On launch, check the environment: if something critical is missing, open
  // the Start tab right away instead of hunting for the problem.
  // Softer rule: a closed opencode alone is no reason to open it - there is a
  // clickable badge for that in the header.
  useEffect(() => {
    void fetchJson<{ checks: { id: string; ok: boolean; level: string }[] }>("/api/setup/status")
      .then((s) => {
        const blocking = s.checks.some(
          (check) => !check.ok && check.level === "critical" && check.id !== "opencode",
        );
        if (blocking) selectTab("setup");
      })
      .catch(() => undefined);
  }, []);

  // Status polling: every 1.5s while indexing, every 8s otherwise.
  const running = status?.status === "running";
  useEffect(() => {
    const interval = setInterval(reloadStatus, running ? 1500 : 8000);
    return () => clearInterval(interval);
  }, [running, reloadStatus]);

  // Switch focus to the log when a job started from another tab.
  useEffect(() => {
    if (running && tab !== "indexing" && tab !== "search") selectTab("indexing");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  /** opencode badge: closed -> launch, running -> bring the window to the front. */
  async function handleOpenCode() {
    setOpenCodeError(null);
    try {
      await fetchJson("/api/opencode-process", {
        method: "POST",
        body: JSON.stringify({ action: health?.opencode?.running ? "focus" : "open" }),
      });
      // When launched again, the state catches up a moment later.
      window.setTimeout(reload, 2500);
    } catch (err) {
      setOpenCodeError((err as Error).message);
    }
  }

  // --- Smooth transition between tabs ---
  // The content fades out (150 ms), the tab is swapped, then it fades back in
  // (~180 ms via CSS). About 0.33 s in total - matching the menu animation.
  const [fading, setFading] = useState(false);
  const fadeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Current tab for handlers that are not re-created (hotkeys). */
  const tabRef = useRef(tab);
  useEffect(() => {
    tabRef.current = tab;
  }, [tab]);

  function selectTab(id: string) {
    if (id === tabRef.current) return; // already open
    if (fadeTimer.current) clearTimeout(fadeTimer.current);
    setFading(true);
    fadeTimer.current = setTimeout(() => {
      setTab(id);
      setFading(false);
      fadeTimer.current = null;
    }, 150);
  }

  // --- Keyboard shortcuts (configured in Overview) ---
  const [hotkeys, setHotkeys] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    setHotkeys(loadHotkeys());
  }, []);
  const updateHotkeys = useCallback((next: Record<string, string>) => {
    setHotkeys(next);
    saveHotkeys(next);
  }, []);
  useEffect(() => {
    if (!hotkeys) return;
    function onKey(e: KeyboardEvent) {
      const combo = comboFromEvent(e);
      const action = Object.entries(hotkeys!).find(
        ([, value]) => value && value === combo,
      )?.[0];
      if (!action) return;
      e.preventDefault();
      if (action.startsWith("tab:")) {
        selectTab(action.slice(4));
      } else if (action === "search-focus") {
        selectTab("search");
        window.setTimeout(() => document.getElementById("search-input")?.focus(), 220);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // selectTab works through tabRef, so closure freshness does not matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hotkeys]);

  // Do not leave a dangling timer on unmount.
  useEffect(() => () => {
    if (fadeTimer.current) clearTimeout(fadeTimer.current);
  }, []);

  // --- Layout: gaps and log width (dragged with the mouse, remembered) ---
  const [leftGap, setLeftGap] = useState(16);
  const [logWidth, setLogWidth] = useState(420);
  const [rightGap, setRightGap] = useState(16);

  // Restore the layout from last time.
  useEffect(() => {
    try {
      const raw = localStorage.getItem("raghive:layout");
      if (!raw) return;
      const saved = JSON.parse(raw) as { leftGap?: number; logWidth?: number; rightGap?: number };
      if (typeof saved.leftGap === "number") setLeftGap(saved.leftGap);
      if (typeof saved.logWidth === "number") setLogWidth(saved.logWidth);
      if (typeof saved.rightGap === "number") setRightGap(saved.rightGap);
    } catch {
      // not critical
    }
  }, []);

  /** Remember the layout (when dragging ends). */
  function saveLayout() {
    try {
      localStorage.setItem("raghive:layout", JSON.stringify({ leftGap, logWidth, rightGap }));
    } catch {
      // not critical
    }
  }

  /** Clamped log width: content never shrinks below what the buttons need. */
  function setLogWidthClamped(value: number) {
    const max = Math.max(280, window.innerWidth - leftGap - rightGap - 460);
    setLogWidth(Math.min(value, max));
  }

  return (
    <div className="app-shell">
      {/* --- Side menu: static, collapses on logo click --- */}
      <Sidebar tab={tab} onSelect={selectTab} />

      {/* Menu -> content gap: empty space, with the handle attached to the content. */}
      <div className="layout-spacer" style={{ width: leftGap }} />
      <DragHandle
        className="gap-handle"
        title={t("Потяни: отступ между меню и контентом")}
        value={leftGap}
        min={0}
        max={320}
        onChange={setLeftGap}
        onCommit={saveLayout}
      />

      {/* --- Content of the selected tab --- */}
      <main className="main-area">
        <div className="main-inner">
          {/* Health badges plus a quick jump to the relevant tab. */}
          <div className="badge-row">
            <button
              className={`badge clickable ${health?.qdrant.ok ? "ok" : "err"}`}
              title={t("Открыть настройки Qdrant")}
              onClick={() => selectTab("settings")}
            >
              <span className="dot" /> Qdrant {health?.qdrant.ok ? health.qdrant.version : t("нет связи")}
            </button>
            <button
              className={`badge clickable ${health?.embedding.ok ? "ok" : health?.embedding.ok === false ? "err" : ""}`}
              title={t("Открыть настройки эмбеддера")}
              onClick={() => selectTab("embeddings")}
            >
              <span className="dot" />
              {t("Эмбеддер")}: {health?.embedding.provider ?? "…"}
              {health?.embedding.ok === false ? t(" (ошибка)") : ""}
            </button>
            <button
              className={`badge clickable ${health?.collection.exists ? "ok" : "warn"}`}
              title={t("Открыть поиск по коллекции")}
              onClick={() => selectTab("search")}
            >
              <span className="dot" />
              {t("Коллекция")}:{" "}
              {health?.collection.exists
                ? `${health.collection.pointsCount ?? 0}${t(" точек")}`
                : t("не создана")}
            </button>
            <button
              className={`badge clickable ${health?.opencode?.running ? "ok" : "err"}`}
              title={t(
                health?.opencode?.running
                  ? "opencode запущен: вывести его окно поверх остальных"
                  : "opencode закрыт: открыть его",
              )}
              onClick={() => void handleOpenCode()}
            >
              <span className="dot" /> opencode{" "}
              {health?.opencode?.running ? t("запущен") : t("закрыт")}
            </button>
            {running && (
              <span className="badge warn">
                <span className="dot" /> {t("Индексация идёт…")}
              </span>
            )}
            {openCodeError && (
              <span className="small" style={{ color: "var(--err)", alignSelf: "center" }}>
                {openCodeError}
              </span>
            )}
          </div>

          {/* Tab content: fades out and in when switching. */}
          <div className={`tab-content ${fading ? "fading" : ""}`}>
            {tab === "setup" && <SetupTab onGo={selectTab} />}
            {tab === "overview" && (
              <OverviewTab
              health={health}
              status={status}
              collection={collection}
              config={config}
              reload={reload}
              onGo={selectTab}
              hotkeys={hotkeys}
              onHotkeysChange={updateHotkeys}
            />
            )}
            {tab === "sources" && <SourcesTab config={config} reload={reload} />}
            {tab === "embeddings" && <EmbeddingsTab config={config} reload={reload} onGo={selectTab} />}
            {tab === "indexing" && (
              <IndexingTab
                status={status}
                collection={collection}
                config={config}
                reload={reload}
                reloadStatus={reloadStatus}
              />
            )}
            {tab === "search" && <SearchTab config={config} reload={reload} />}
            {tab === "settings" && (
              <SettingsTab config={config} collection={collection} reload={reload} />
            )}
          </div>
        </div>

      </main>

      {/* Content/log divider: drag to set the log width. */}
      <DragHandle
        className="index-divider"
        title={t("Потяни: ширина лога")}
        value={logWidth}
        min={280}
        max={1200}
        invert
        onChange={setLogWidthClamped}
        onCommit={saveLayout}
      />

      {/* The log is visible on every tab. */}
      <LogDock log={status?.log ?? []} width={logWidth} marginRight={0} />

      {/* Log -> right edge gap: the handle is attached to the log, the space is behind it. */}
      <DragHandle
        className="gap-handle"
        title={t("Потяни: отступ лога от края")}
        value={rightGap}
        min={0}
        max={320}
        invert
        onChange={setRightGap}
        onCommit={saveLayout}
      />
      <div className="layout-spacer" style={{ width: rightGap }} />

      {/* Floating import progress window - visible from any tab. */}
      <ImportProgress />
    </div>
  );
}
