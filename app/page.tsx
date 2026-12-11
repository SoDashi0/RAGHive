// =============================================================================
// app/page.tsx — «оболочка» приложения: шапка, бейджи статуса, вкладки.
//
// Данные и единый polling живут здесь, вкладки — тупые компоненты,
// которые получают пропсы. Так проще довайбкодить: новая вкладка =
// новый файл в components/tabs + одна строка в TABS (components/Sidebar.tsx).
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
 * Тонкая ручка для перетаскивания (отступы, ширина лога).
 * invert нужен, когда ручка справа: рост значения при движении влево.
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
  /** Ошибка действия с opencode (кратко, рядом с бейджами). */
  const [openCodeError, setOpenCodeError] = useState<string | null>(null);

  /** Перечитать конфиг + здоровье. Вызывается вкладками после изменений. */
  const reload = useCallback(() => {
    void fetchJson<ConfigResponse>("/api/config").then(setConfig).catch(() => undefined);
    void fetchJson<HealthResponse>("/api/health").then(setHealth).catch(() => undefined);
    void fetchJson<CollectionResponse>("/api/collection").then(setCollection).catch(() => undefined);
  }, []);

  /** Опрос статуса индексации: активно во время работы, реже в покое. */
  const reloadStatus = useCallback(() => {
    void fetchJson<StatusResponse>("/api/index/status").then(setStatus).catch(() => undefined);
  }, []);

  useEffect(() => {
    reload();
    reloadStatus();
  }, [reload, reloadStatus]);

  // При запуске проверяем окружение: если не готово что-то критичное,
  // сразу открываем «Начало», чтобы не искать проблему по вкладкам.
  // Мягче: закрытый opencode сам по себе не повод открывать вкладку -
  // для него есть кликабельный бейдж в шапке.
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

  // Опрос статуса: пока индексация идёт — каждые 1.5с, потом каждые 8с.
  const running = status?.status === "running";
  useEffect(() => {
    const interval = setInterval(reloadStatus, running ? 1500 : 8000);
    return () => clearInterval(interval);
  }, [running, reloadStatus]);

  // Авто-переключение фокуса на лог, когда задача стартовала из другой вкладки.
  useEffect(() => {
    if (running && tab !== "indexing" && tab !== "search") selectTab("indexing");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  /** Бейдж opencode: закрыт -> открыть, запущен -> вывести окно поверх. */
  async function handleOpenCode() {
    setOpenCodeError(null);
    try {
      await fetchJson("/api/opencode-process", {
        method: "POST",
        body: JSON.stringify({ action: health?.opencode?.running ? "focus" : "open" }),
      });
      // Если открыли заново — состояние подтянется чуть позже.
      window.setTimeout(reload, 2500);
    } catch (err) {
      setOpenCodeError((err as Error).message);
    }
  }

  // --- Плавный переход между вкладками ---
  // Сначала контент гаснет (150 мс), затем подменяется вкладка и он проявляется
  // снова (ещё ~180 мс CSS-переходом). Итого ~0.33 с — как выдвижение меню.
  const [fading, setFading] = useState(false);
  const fadeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Текущая вкладка для обработчиков, которые не пересоздаются (горячие клавиши). */
  const tabRef = useRef(tab);
  useEffect(() => {
    tabRef.current = tab;
  }, [tab]);

  function selectTab(id: string) {
    if (id === tabRef.current) return; // уже открыта
    if (fadeTimer.current) clearTimeout(fadeTimer.current);
    setFading(true);
    fadeTimer.current = setTimeout(() => {
      setTab(id);
      setFading(false);
      fadeTimer.current = null;
    }, 150);
  }

  // --- Горячие клавиши (настраиваются в «Обзоре») ---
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
    // selectTab работает через tabRef, поэтому свежесть замыкания не важна.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hotkeys]);

  // Не оставляем висящий таймер при размонтировании.
  useEffect(() => () => {
    if (fadeTimer.current) clearTimeout(fadeTimer.current);
  }, []);

  // --- Каркас: отступы и ширина лога (тянутся мышкой, запоминаются) ---
  const [leftGap, setLeftGap] = useState(16);
  const [logWidth, setLogWidth] = useState(420);
  const [rightGap, setRightGap] = useState(16);

  // Восстанавливаем раскладку из прошлого раза.
  useEffect(() => {
    try {
      const raw = localStorage.getItem("raghive:layout");
      if (!raw) return;
      const saved = JSON.parse(raw) as { leftGap?: number; logWidth?: number; rightGap?: number };
      if (typeof saved.leftGap === "number") setLeftGap(saved.leftGap);
      if (typeof saved.logWidth === "number") setLogWidth(saved.logWidth);
      if (typeof saved.rightGap === "number") setRightGap(saved.rightGap);
    } catch {
      // не критично
    }
  }, []);

  /** Запомнить раскладку (по окончании перетаскивания). */
  function saveLayout() {
    try {
      localStorage.setItem("raghive:layout", JSON.stringify({ leftGap, logWidth, rightGap }));
    } catch {
      // не критично
    }
  }

  /** Ширина лога с защитой: контент не сжимается меньше, чем нужно кнопкам. */
  function setLogWidthClamped(value: number) {
    const max = Math.max(280, window.innerWidth - leftGap - rightGap - 460);
    setLogWidth(Math.min(value, max));
  }

  return (
    <div className="app-shell">
      {/* --- Боковое меню: статичное, сворачивается по клику на соту --- */}
      <Sidebar tab={tab} onSelect={selectTab} />

      {/* Отступ меню -> контент: пустое место, а ручка прилеплена к контенту. */}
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

      {/* --- Контент выбранной вкладки --- */}
      <main className="main-area">
        <div className="main-inner">
          {/* Бейджи здоровья + быстрый переход в нужную вкладку.
              (тот же смысл, что проверки [0/6] в старом батнике) */}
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

          {/* Контент вкладки: плавно гаснет и проявляется при переходе. */}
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

      {/* Разделитель контент/лог: тянем, чтобы задать ширину лога. */}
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

      {/* Лог виден на всех вкладках. */}
      <LogDock log={status?.log ?? []} width={logWidth} marginRight={0} />

      {/* Отступ лога от правого края: ручка прилеплена к логу, место — за ней. */}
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

      {/* Плавающее окно прогресса импорта — видно из любой вкладки. */}
      <ImportProgress />
    </div>
  );
}
