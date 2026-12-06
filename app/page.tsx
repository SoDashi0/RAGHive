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
import { Sidebar } from "@/components/Sidebar";
import { comboFromEvent, loadHotkeys, saveHotkeys } from "@/lib/hotkeys";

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

  // При запуске проверяем окружение: если что-то критичное не готово,
  // сразу открываем «Начало», чтобы не искать проблему по вкладкам.
  useEffect(() => {
    void fetchJson<{ allCriticalOk: boolean }>("/api/setup/status")
      .then((s) => {
        if (!s.allCriticalOk) setTab("setup");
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

  return (
    <div className="app-shell">
      {/* --- Боковое меню: статичное, сворачивается по клику на соту --- */}
      <Sidebar tab={tab} onSelect={selectTab} />

      {/* --- Контент выбранной вкладки --- */}
      <main className="main-area">
        <div className="main-inner">
          {/* Бейджи здоровья + быстрый переход в нужную вкладку.
              (тот же смысл, что проверки [0/6] в старом батнике) */}
          <div className="badge-row">
            <button
              className={`badge clickable ${health?.qdrant.ok ? "ok" : "err"}`}
              title="Открыть настройки Qdrant"
              onClick={() => selectTab("settings")}
            >
              <span className="dot" /> Qdrant {health?.qdrant.ok ? health.qdrant.version : "нет связи"}
            </button>
            <button
              className={`badge clickable ${health?.embedding.ok ? "ok" : health?.embedding.ok === false ? "err" : ""}`}
              title="Открыть настройки эмбеддера"
              onClick={() => selectTab("embeddings")}
            >
              <span className="dot" />
              Эмбеддер: {health?.embedding.provider ?? "…"}
              {health?.embedding.ok === false ? " (ошибка)" : ""}
            </button>
            <button
              className={`badge clickable ${health?.collection.exists ? "ok" : "warn"}`}
              title="Открыть поиск по коллекции"
              onClick={() => selectTab("search")}
            >
              <span className="dot" />
              Коллекция: {health?.collection.exists ? `${health.collection.pointsCount ?? 0} точек` : "не создана"}
            </button>
            <button
              className={`badge clickable ${health?.opencode?.running ? "ok" : "err"}`}
              title={
                health?.opencode?.running
                  ? "opencode запущен: вывести его окно поверх остальных"
                  : "opencode закрыт: открыть его"
              }
              onClick={() => void handleOpenCode()}
            >
              <span className="dot" /> opencode {health?.opencode?.running ? "запущен" : "закрыт"}
            </button>
            {running && (
              <span className="badge warn">
                <span className="dot" /> Индексация идёт…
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
            {tab === "embeddings" && <EmbeddingsTab config={config} reload={reload} />}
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
            {tab === "settings" && <SettingsTab config={config} collection={collection} reload={reload} />}
          </div>
        </div>

        {/* Плавающее окно прогресса импорта — видно из любой вкладки. */}
        <ImportProgress />
      </main>
    </div>
  );
}
