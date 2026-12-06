// =============================================================================
// components/tabs/IndexingTab.tsx — «Индексация»: запуск, живой прогресс, лог.
// Инкрементальный запуск — обычный сценарий (быстро, трогает только изменённое).
// Полная пересборка — «красная кнопка»: стереть всё и залить заново.
//
// В 0.2 у полной пересборки появился выбор: удалить ли заодно кэш OpenCodeRAG
// (.opencode\wiki и rag_db). Три кнопки: удалить кэш и пересобрать /
// пересобрать без удаления / отмена. Если пути к кэшу не заданы, при нажатии
// «Пересобрать и удалить кэш» показывается подсказка (без всплывающего окна).
// =============================================================================

"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import {
  CleanupResponse,
  CollectionResponse,
  CollectionsResponse,
  ConfigResponse,
  ExportInfoResponse,
  ExportResponse,
  fetchJson,
  HistoryResponse,
  StatusResponse,
} from "../lib-client";
import { FolderBrowser } from "../FolderBrowser";
import { ImportModal } from "../ImportModal";
import { AutoIndexTab } from "./AutoIndexTab";

/** Человекочитаемый размер файла. */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

export function IndexingTab({
  status,
  collection,
  config,
  reload,
  reloadStatus,
}: {
  status: StatusResponse | null;
  collection: CollectionResponse | null;
  config: ConfigResponse | null;
  reload: () => void;
  reloadStatus: () => void;
}) {
  const [busy, setBusy] = useState<"start" | "fullClean" | "fullKeep" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmFull, setConfirmFull] = useState(false);
  const [cleanup, setCleanup] = useState<CleanupResponse | null>(null);
  const [cleanupError, setCleanupError] = useState<string | null>(null);
  /** Подсказка в панели пересборки (например, «укажи путь к кэшу»). */
  const [panelNotice, setPanelNotice] = useState<string | null>(null);
  /** opencode запущен: спрашиваем, закрыть его или продолжить. */
  const [openCodeWarning, setOpenCodeWarning] = useState<{
    body: { fullRebuild: boolean; cleanOpenCode: boolean };
    processes: { pid: number; name: string }[];
  } | null>(null);
  /** Журнал прошлых прогонов + настройки хранения. */
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  /** id раскрытой записи журнала (null = все свёрнуты). */
  const [openEntry, setOpenEntry] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  // --- Экспорт чанков (окно поверх вкладки) ---
  const [exportOpen, setExportOpen] = useState(false);
  const [collections, setCollections] = useState<CollectionsResponse["collections"] | null>(null);
  const [selectedCollections, setSelectedCollections] = useState<string[]>([]);
  const [withVectors, setWithVectors] = useState(false);
  const [destMode, setDestMode] = useState<"downloads" | "custom" | "path">("downloads");
  const [customPath, setCustomPath] = useState("");
  const [oneOffPath, setOneOffPath] = useState("");
  const [downloadsDir, setDownloadsDir] = useState("");
  const [browserTarget, setBrowserTarget] = useState<"custom" | "path" | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<ExportResponse | null>(null);
  /** Окно импорта (⤒). */
  const [importOpen, setImportOpen] = useState(false);

  // --- Двухколоночный экран: ширина левой колонки (перетаскивается) ---
  const layoutRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [leftWidth, setLeftWidth] = useState(620);

  // --- Фильтры лога ---
  const [logLevel, setLogLevel] = useState<"all" | "ok" | "err" | "warn" | "info">("all");
  const [logText, setLogText] = useState("");
  const [autoScroll, setAutoScroll] = useState(true);
  const logRef = useRef<HTMLDivElement>(null);

  // --- Фильтры истории ---
  const [histFrom, setHistFrom] = useState("");
  const [histTo, setHistTo] = useState("");
  const [histStatus, setHistStatus] = useState("all");
  const [histText, setHistText] = useState("");

  // Ширину колонок запоминаем между запусками.
  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem("raghive:indexLeftWidth"));
      if (Number.isFinite(saved) && saved >= 320) setLeftWidth(saved);
    } catch {
      // не критично
    }
  }, []);

  // Автоскролл лога вниз, если включён.
  useEffect(() => {
    if (autoScroll && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [status?.log?.length, autoScroll, logLevel, logText]);

  /** Начали тянуть разделитель. */
  function onDividerDown(e: ReactPointerEvent<HTMLDivElement>) {
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  /** Тянем: левая колонка следует за курсором в пределах разумного. */
  function onDividerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragging.current || !layoutRef.current) return;
    const rect = layoutRef.current.getBoundingClientRect();
    const next = Math.min(Math.max(320, e.clientX - rect.left), rect.width - 340);
    setLeftWidth(next);
  }

  /** Отпустили: запоминаем ширину. */
  function onDividerUp() {
    if (!dragging.current) return;
    dragging.current = false;
    try {
      localStorage.setItem("raghive:indexLeftWidth", String(Math.round(leftWidth)));
    } catch {
      // не критично
    }
  }

  const running = status?.status === "running";
  const percent =
    status && status.filesTotal > 0
      ? Math.round((status.filesDone / status.filesTotal) * 100)
      : running
        ? 2
        : 0;

  // Открыли предупреждение о полной пересборке -> узнаём, что лежит в кэше.
  useEffect(() => {
    if (!confirmFull) return;
    setCleanup(null);
    setCleanupError(null);
    setPanelNotice(null);
    void fetchJson<CleanupResponse>("/api/opencode-cleanup")
      .then(setCleanup)
      .catch((err: Error) => setCleanupError(err.message));
  }, [confirmFull]);

  /** Нажали «Пересобрать и удалить кэш»: без путей — только подсказка. */
  function startWithCleanup() {
    if (!cleanup) return; // ещё проверяем кэш
    if (!cleanup.enabled) {
      setPanelNotice("Чистка кэша выключена в «Настройках».");
      return;
    }
    if (cleanup.targets.length === 0) {
      setPanelNotice(
        "Укажите путь к кэшу в настройках: вкладка «Настройки» → «Чистка кэша OpenCodeRAG» → «+ Добавить папку» или впиши путь вручную.",
      );
      return;
    }
    void start(true, true);
  }

  async function start(
    fullRebuild: boolean,
    cleanOpenCode = false,
    openCodeAction?: "close" | "ignore",
  ) {
    setBusy(fullRebuild ? (cleanOpenCode ? "fullClean" : "fullKeep") : "start");
    setError(null);
    try {
      // fetch вручную: на 409 с запущенным opencode нужно показать выбор,
      // а не просто выбросить ошибку.
      const res = await fetch("/api/index", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullRebuild, cleanOpenCode, openCodeAction }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data?.openCode?.running) {
        setConfirmFull(false);
        setOpenCodeWarning({
          body: { fullRebuild, cleanOpenCode },
          processes: data.openCode.processes ?? [],
        });
        return;
      }
      if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
      setConfirmFull(false);
      setOpenCodeWarning(null);
      reloadStatus();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function cancel() {
    setBusy("cancel");
    try {
      await fetchJson("/api/index/cancel", { method: "POST" });
      reloadStatus();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  /** Перечитать журнал индексаций (data/history.json). */
  const refreshHistory = useCallback(async () => {
    try {
      setHistory(await fetchJson<HistoryResponse>("/api/history"));
    } catch {
      // Журнал не критичен для вкладки — оставляем прошлое состояние.
    }
  }, []);

  // Журнал обновляем при открытии вкладки и когда очередной прогон завершился.
  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory, status?.finishedAt]);

  /** Сохранить лимиты хранения журнала (сервер сразу подрежет файл). */
  async function saveRetention(body: Record<string, unknown>) {
    try {
      await fetchJson("/api/config", { method: "PUT", body: JSON.stringify({ history: body }) });
      await refreshHistory();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  /** Открыть окно экспорта и подгрузить коллекции + запомненные пути. */
  async function openExport() {
    setExportOpen(true);
    setExportError(null);
    setExportResult(null);
    setCollections(null);
    setWithVectors(false);
    setDestMode(config?.exportSettings.destination ?? "downloads");
    setCustomPath(config?.exportSettings.customPath ?? "");
    setOneOffPath(config?.exportSettings.lastPath ?? "");
    setSelectedCollections(config ? [config.qdrant.collection] : []);
    try {
      const [cols, info] = await Promise.all([
        fetchJson<CollectionsResponse>("/api/collections"),
        fetchJson<ExportInfoResponse>("/api/export"),
      ]);
      setCollections(cols.collections);
      setDownloadsDir(info.downloadsDir);
      // Сохранённой коллекции может уже не быть — тогда берём первую.
      setSelectedCollections((prev) => {
        const stillThere = prev.filter((n) => cols.collections.some((c) => c.name === n));
        return stillThere.length ? stillThere : cols.collections.slice(0, 1).map((c) => c.name);
      });
    } catch (err) {
      setExportError((err as Error).message);
    }
  }

  /** Отметить/снять коллекцию в списке экспорта. */
  function toggleCollection(name: string) {
    setSelectedCollections((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name],
    );
  }

  /** Запустить выгрузку выбранного. */
  async function runExport() {
    if (!selectedCollections.length) {
      setExportError("Выбери хотя бы одну коллекцию.");
      return;
    }
    const dir = destMode === "downloads" ? "" : destMode === "custom" ? customPath : oneOffPath;
    if (destMode !== "downloads" && !dir.trim()) {
      setExportError("Укажи папку для сохранения.");
      return;
    }
    setExporting(true);
    setExportError(null);
    setExportResult(null);
    try {
      setExportResult(
        await fetchJson<ExportResponse>("/api/export", {
          method: "POST",
          body: JSON.stringify({
            collections: selectedCollections,
            withVectors,
            destination: { mode: destMode, path: dir || undefined },
          }),
        }),
      );
    } catch (err) {
      setExportError((err as Error).message);
    } finally {
      setExporting(false);
    }
  }

  /** Лог с учётом фильтров (уровень + текст). */
  const filteredLog = (status?.log ?? []).filter((line) => {
    if (logText && !line.toLowerCase().includes(logText.toLowerCase())) return false;
    if (logLevel === "all") return true;
    const kind = line.startsWith("+")
      ? "ok"
      : line.startsWith("!")
        ? "err"
        : line.startsWith("-")
          ? "warn"
          : "info";
    return kind === logLevel;
  });

  /** История с учётом фильтров (даты, статус, текст). */
  const filteredEntries = (history?.entries ?? []).filter((e) => {
    if (histStatus !== "all" && e.status !== histStatus) return false;
    const started = Date.parse(e.startedAt);
    if (histFrom && started < Date.parse(histFrom + "T00:00:00")) return false;
    if (histTo && started > Date.parse(histTo + "T23:59:59")) return false;
    if (histText.trim()) {
      const needle = histText.trim().toLowerCase();
      const hay = `${e.mode} ${e.status} ${e.fatalError ?? ""} ${e.errors
        .map((x) => `${x.file} ${x.message}`)
        .join(" ")}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });

  return (
    <div>
      {/* Две колонки: слева настройки/история, справа живой лог.
          Разделитель можно тянуть, ширина запоминается. */}
      <div className="index-layout" ref={layoutRef}>
        <div className="index-left" style={{ width: leftWidth }}>
      {/* --- Кнопки запуска --- */}
      <div className="card">
        <div className="row between">
          <div>
            <h3 className="card-title" style={{ marginBottom: 0 }}>
              Запуск
            </h3>
            <p className="hint" style={{ marginBottom: 0 }}>
              Инкрементально: только изменённые файлы.
            </p>
          </div>
          <div className="row">
            {running ? (
              <button
                className="btn danger"
                title="Остановить индексацию после текущего файла"
                onClick={() => void cancel()}
                disabled={busy !== null}
              >
                {busy === "cancel" ? <span className="spinner" /> : "Остановить"}
              </button>
            ) : (
              <>
                <button
                  className="btn primary"
                  title="Запустить инкрементальную индексацию: обновятся только изменённые файлы"
                  onClick={() => void start(false)}
                  disabled={busy !== null}
                >
                  {busy === "start" ? <span className="spinner" /> : "Индексировать"}
                </button>
                <button
                  className="btn"
                  title="Удалить все векторы и манифест, затем проиндексировать всё заново"
                  onClick={() => setConfirmFull((v) => !v)}
                  disabled={busy !== null}
                >
                  Полная пересборка
                </button>
                <button
                  className="btn icon-btn"
                  title="Экспорт чанков в JSON (формат raghive-chunks)"
                  aria-label="Экспорт чанков в JSON"
                  onClick={() => void openExport()}
                  disabled={busy !== null}
                >
                  ⤓
                </button>
                <button
                  className="btn icon-btn"
                  title="Импорт чанков из JSON (raghive-chunks или старый chunks.json)"
                  aria-label="Импорт чанков из JSON"
                  onClick={() => setImportOpen(true)}
                  disabled={busy !== null}
                >
                  ⤒
                </button>
              </>
            )}
          </div>
        </div>
        {error && (
          <p className="small" style={{ color: "var(--err)", marginTop: 10, marginBottom: 0 }}>
            {error}
          </p>
        )}
        {status?.status === "error" && status.error && (
          <p
            className="small"
            style={{ color: "var(--err)", marginTop: 10, marginBottom: 0 }}
          >
            Последняя ошибка: {status.error}
          </p>
        )}
      </div>

      {/* --- Предупреждение о полной пересборке (третий выбор: удалить кэш?) --- */}
      {confirmFull && !running && (
        <div className="card" style={{ borderColor: "rgba(248,113,113,.45)" }}>
          <h3 className="card-title" style={{ color: "var(--err)" }}>
            Полная пересборка
          </h3>
          <p className="small muted" style={{ marginTop: 0 }}>
            Будут удалены <b style={{ color: "var(--text)" }}>все векторы</b> коллекции «
            {collection?.collection ?? "…"}»{collection?.exists ? ` (${collection.pointsCount ?? 0} точек)` : ""} и
            манифест индексации. Потом все файлы проиндексируются заново — это может занять время.
          </p>

          {cleanupError && (
            <p className="small" style={{ color: "var(--err)" }}>
              Не удалось проверить кэш OpenCodeRAG: {cleanupError}
            </p>
          )}
          {!cleanup && !cleanupError && (
            <p className="hint">Проверяю кэш OpenCodeRAG…</p>
          )}
          {cleanup && !cleanup.enabled && (
            <p className="hint">
              Чистка кэша OpenCodeRAG выключена во вкладке «Настройки» — можно только пересобрать.
            </p>
          )}
          {panelNotice && (
            <p className="small" style={{ color: "var(--warn)" }}>
              {panelNotice}
            </p>
          )}
          {cleanup?.enabled && (
            <>
              <p className="small muted">
                Дополнительно можно удалить <b style={{ color: "var(--text)" }}>кэш OpenCodeRAG</b> —
                это собственный индекс плагина OpenCodeRAG по файлам проекта. opencode может
                отвечать по нему даже после того, как база RAG пересобрана, — получаются
                «фантомные» знания. Где лежит кэш — смотри в «Настройках» перед нажатием.
              </p>
              <p className="hint">
                Если плагин OpenCodeRAG включён, он может собрать wiki заново при следующем
                запуске opencode — тогда чистку придётся повторить.
              </p>
            </>
          )}

          <div className="row" style={{ flexWrap: "wrap", marginTop: 6 }}>
            <button
              className="btn danger"
              title="Удалить векторы, манифест и кэш OpenCodeRAG, затем проиндексировать всё заново"
              onClick={startWithCleanup}
              disabled={busy !== null}
            >
              {busy === "fullClean" ? <span className="spinner" /> : "Пересобрать и удалить кэш"}
            </button>
            <button
              className="btn primary"
              title="Удалить векторы и манифест, кэш OpenCodeRAG не трогать"
              onClick={() => void start(true, false)}
              disabled={busy !== null}
            >
              {busy === "fullKeep" ? <span className="spinner" /> : "Пересобрать без удаления"}
            </button>
            <button
              className="btn small"
              title="Ничего не пересобирать"
              onClick={() => setConfirmFull(false)}
              disabled={busy !== null}
            >
              Отмена
            </button>
          </div>
        </div>
      )}

      {/* --- opencode запущен: закрыть его или продолжить --- */}
      {openCodeWarning && !running && (
        <div className="card" style={{ borderColor: "rgba(251,191,36,.45)" }}>
          <h3 className="card-title" style={{ color: "var(--warn)" }}>
            opencode сейчас запущен
          </h3>
          <p className="small muted" style={{ marginTop: 0 }}>
            Найдено процессов: <b>{openCodeWarning.processes.length}</b>. opencode держит
            открытыми файлы кэша/wiki и может мешать корректной работе базы во время
            индексации. Закрой его вручную через диспетчер задач или разреши консоли
            закрыть самой.
          </p>
          <p className="small muted">
            Если закрыть сейчас,{" "}
            <b style={{ color: "var(--gold-2)" }}>opencode откроется автоматически</b> после
            завершения индексации.
          </p>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <button
              className="btn danger"
              title="Закроет все процессы opencode и откроет его снова после индексации"
              onClick={() =>
                void start(
                  openCodeWarning.body.fullRebuild,
                  openCodeWarning.body.cleanOpenCode,
                  "close",
                )
              }
              disabled={busy !== null}
            >
              Закрыть opencode и продолжить
            </button>
            <button
              className="btn"
              title="Индексировать, не закрывая opencode (может быть менее корректно)"
              onClick={() =>
                void start(
                  openCodeWarning.body.fullRebuild,
                  openCodeWarning.body.cleanOpenCode,
                  "ignore",
                )
              }
              disabled={busy !== null}
            >
              Продолжить, не закрывая
            </button>
            <button
              className="btn small"
              title="Не запускать индексацию"
              onClick={() => setOpenCodeWarning(null)}
              disabled={busy !== null}
            >
              Отмена
            </button>
          </div>
        </div>
      )}

      {/* --- Прогресс --- */}
      {running && (
        <div className="card">
          <h3 className="card-title">
            <span className="spinner" style={{ marginRight: 8 }} /> {status?.phase || "…"}
          </h3>
          <div className="progress-track" style={{ marginBottom: 10 }}>
            <div className="progress-fill" style={{ width: `${percent}%` }} />
          </div>
          <p className="small muted mono" style={{ margin: 0, wordBreak: "break-all" }}>
            {status?.current || "…"} ({status?.filesDone ?? 0}/{status?.filesTotal ?? 0} файлов)
          </p>
        </div>
      )}

      {/* --- Итоговый отчёт --- */}
      {status?.report && !running && (
        <div className="card">
          <h3 className="card-title">Отчёт последней индексации</h3>
          <div className="grid-3" style={{ marginBottom: 12 }}>
            <div>
              <div className="stat-num">{status.report.filesUpdated}</div>
              <div className="stat-label">обновлено файлов</div>
            </div>
            <div>
              <div className="stat-num">{status.report.filesSkipped}</div>
              <div className="stat-label">пропущено (без изменений)</div>
            </div>
            <div>
              <div className="stat-num">{status.report.chunksAdded}</div>
              <div className="stat-label">кусков залито</div>
            </div>
          </div>
          {status.report.filesDeleted > 0 && (
            <p className="small muted">Удалено исчезнувших файлов: {status.report.filesDeleted}</p>
          )}
          {status.report.opencodeCleanup && (
            <div>
              <p className="small muted" style={{ margin: "6px 0 2px" }}>
                Кэш OpenCodeRAG: удалено папок{" "}
                {status.report.opencodeCleanup.removed.length}, уже отсутствовало{" "}
                {status.report.opencodeCleanup.absent.length}
                {status.report.opencodeCleanup.failed.length > 0 &&
                  `, ошибок ${status.report.opencodeCleanup.failed.length}`}
              </p>
              {status.report.opencodeCleanup.failed.map((f, i) => (
                <p key={i} className="small mono" style={{ margin: "2px 0", color: "var(--err)" }}>
                  {f.path}: {f.message}
                </p>
              ))}
            </div>
          )}
          {status.report.errors.length > 0 && (
            <div>
              <p className="small" style={{ color: "var(--warn)", margin: "8px 0 4px" }}>
                Ошибки по {status.report.errors.length} файлам:
              </p>
              {status.report.errors.map((e, i) => (
                <p key={i} className="small mono" style={{ margin: "2px 0", color: "var(--err)" }}>
                  {e.file}: {e.message}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* --- Лог-терминал (фильтры; справа от настроек) --- */}
      {/* --- Автоиндексация (перенесена из отдельной вкладки) --- */}
      <AutoIndexTab config={config} reload={reload} />

      {/* --- История индексаций: журнал прогонов из data/history.json --- */}
      <div className="card">
        <div className="row between" style={{ marginBottom: 10 }}>
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            История индексаций
          </h3>
          <div className="row">
            <button className="btn small" onClick={() => void refreshHistory()}>
              Обновить
            </button>
            {confirmClear ? (
              <>
                <span className="small" style={{ color: "var(--warn)" }}>
                  Журнал будет очищен. Точно?
                </span>
                <button
                  className="btn danger small"
                  title="Удалить весь журнал прогонов безвозвратно"
                  onClick={async () => {
                    try {
                      await fetchJson("/api/history", { method: "DELETE" });
                      setConfirmClear(false);
                      await refreshHistory();
                    } catch (err) {
                      setError((err as Error).message);
                    }
                  }}
                >
                  Да, очистить
                </button>
                <button className="btn small" title="Не очищать журнал" onClick={() => setConfirmClear(false)}>
                  Отмена
                </button>
              </>
            ) : (
              <button className="btn small" title="Удалить весь журнал прогонов" onClick={() => setConfirmClear(true)}>
                Очистить
              </button>
            )}
          </div>
        </div>

        {/* Лимиты хранения: 0 = без ограничения. */}
        <div className="row" style={{ flexWrap: "wrap", gap: 10, marginBottom: 6 }}>
          <div className="field" style={{ marginBottom: 0, width: 190 }}>
            <label>Хранить последних прогонов</label>
            <input
              className="input mono"
              title="Сколько последних прогонов держать в журнале (0 = без ограничения)"
              type="number"
              min={0}
              defaultValue={history?.settings.maxEntries ?? 200}
              onBlur={(e) => {
                const v = Math.max(0, Math.floor(Number(e.target.value) || 0));
                if (v !== history?.settings.maxEntries) void saveRetention({ maxEntries: v });
              }}
            />
          </div>
          <div className="field" style={{ marginBottom: 0, width: 150 }}>
            <label>Удалять старше</label>
            <input
              className="input mono"
              title="Удалять записи журнала старше этого значения (0 = не удалять)"
              type="number"
              min={0}
              defaultValue={history?.settings.maxAgeValue ?? 0}
              onBlur={(e) => {
                const v = Math.max(0, Math.floor(Number(e.target.value) || 0));
                if (v !== history?.settings.maxAgeValue) void saveRetention({ maxAgeValue: v });
              }}
            />
          </div>
          <div className="field" style={{ marginBottom: 0, width: 120 }}>
            <label>Единица</label>
            <select
              className="input"
              title="Единица возраста: часы или дни"
              value={history?.settings.maxAgeUnit ?? "days"}
              onChange={(e) => void saveRetention({ maxAgeUnit: e.target.value })}
            >
              <option value="hours">часы</option>
              <option value="days">дни</option>
            </select>
          </div>
        </div>
        <p className="hint" style={{ marginTop: 0 }}>
          0 в поле = без ограничения. Например: хранить 200 прогонов и удалять старше 30 дней.
        </p>

        {history && history.entries.length > 0 ? (
          <>
            {/* Фильтры журнала: даты, статус, текст (файл/ошибка). */}
            <div className="row" style={{ flexWrap: "wrap", marginBottom: 8 }}>
              <input
                type="date"
                className="input"
                style={{ width: 150 }}
                title="Показывать прогоны с этой даты"
                value={histFrom}
                onChange={(e) => setHistFrom(e.target.value)}
              />
              <input
                type="date"
                className="input"
                style={{ width: 150 }}
                title="Показывать прогоны по эту дату"
                value={histTo}
                onChange={(e) => setHistTo(e.target.value)}
              />
              <select
                className="input"
                style={{ width: 140 }}
                title="Фильтр по статусу прогона"
                value={histStatus}
                onChange={(e) => setHistStatus(e.target.value)}
              >
                <option value="all">Все статусы</option>
                <option value="done">Успех</option>
                <option value="error">Ошибка</option>
                <option value="cancelled">Отменено</option>
              </select>
              <input
                className="input"
                style={{ flex: 1, minWidth: 160 }}
                title="Поиск по файлам и ошибкам"
                placeholder="Файл или ошибка…"
                value={histText}
                onChange={(e) => setHistText(e.target.value)}
              />
            </div>
            {filteredEntries.length === 0 ? (
              <div className="empty">Под фильтр ничего не попало.</div>
            ) : (
          <div className="history-scroll">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Когда</th>
                  <th>Что</th>
                  <th>Время</th>
                  <th>Файлы</th>
                  <th>Куски</th>
                  <th>Ошибки</th>
                </tr>
              </thead>
              <tbody>
                {filteredEntries.map((e) => (
                  <Fragment key={e.id}>
                    <tr
                      className="history-row"
                      title="Нажми, чтобы раскрыть ошибки этого прогона"
                      onClick={() => setOpenEntry(openEntry === e.id ? null : e.id)}
                    >
                      <td className="mono">{new Date(e.startedAt).toLocaleString()}</td>
                      <td>
                        {e.mode === "full"
                          ? "полная"
                          : e.mode === "auto"
                            ? "авто"
                            : e.mode === "schedule"
                              ? "расписание"
                              : "инкремент"}
                        {e.status !== "done" && (
                          <span style={{ color: e.status === "error" ? "var(--err)" : "var(--warn)" }}>
                            {" "}
                            · {e.status === "error" ? "ошибка" : "отменено"}
                          </span>
                        )}
                      </td>
                      <td className="mono">{(e.durationMs / 1000).toFixed(1)} с</td>
                      <td className="mono">
                        +{e.filesUpdated} ~{e.filesSkipped} −{e.filesDeleted}
                      </td>
                      <td className="mono">{e.chunksAdded}</td>
                      <td
                        className="mono"
                        style={{
                          color:
                            e.errors.length + (e.fatalError ? 1 : 0) > 0 ? "var(--err)" : undefined,
                        }}
                      >
                        {e.errors.length + (e.fatalError ? 1 : 0)}
                      </td>
                    </tr>
                    {openEntry === e.id && (
                      <tr>
                        <td colSpan={6} className="history-detail">
                          <div className="small muted">
                            {new Date(e.startedAt).toLocaleString()} →{" "}
                            {new Date(e.finishedAt).toLocaleString()} · файлов всего: {e.filesTotal}
                          </div>
                          {e.fatalError && (
                            <div className="small mono" style={{ color: "var(--err)", marginTop: 6 }}>
                              ФАТАЛЬНО: {e.fatalError}
                            </div>
                          )}
                          {e.errors.length === 0 && !e.fatalError && (
                            <div className="small" style={{ color: "var(--ok)", marginTop: 6 }}>
                              Ошибок нет.
                            </div>
                          )}
                          {e.errors.map((err, i) => (
                            <div
                              key={i}
                              className="small mono"
                              style={{ color: "var(--err)", marginTop: 4, wordBreak: "break-word" }}
                            >
                              {err.file}: {err.message}
                            </div>
                          ))}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
            )}
          </>
        ) : (
          <div className="empty">Пока пусто — прогонов ещё не было.</div>
        )}

        <p className="hint" style={{ marginBottom: 0, marginTop: 10 }}>
          Файл истории: <span className="mono">{history?.path ?? "data\\history.json"}</span> —
          обычный JSON, можно просто забрать файл.
        </p>
      </div>

        </div>
        <div
          className="index-divider"
          title="Потяни, чтобы изменить ширину колонок"
          onPointerDown={onDividerDown}
          onPointerMove={onDividerMove}
          onPointerUp={onDividerUp}
        />
        <div className="index-right">
          {/* --- Лог-терминал с фильтрами --- */}
          <div className="card" style={{ marginBottom: 0 }}>
            <div className="row between" style={{ marginBottom: 8 }}>
              <h3 className="card-title" style={{ marginBottom: 0 }}>
                Лог
              </h3>
              <span className="hint">
                {filteredLog.length} из {status?.log?.length ?? 0}
              </span>
            </div>
            <div className="row" style={{ flexWrap: "wrap", marginBottom: 8 }}>
              <select
                className="input"
                style={{ width: 140 }}
                title="Фильтр по типу строки"
                value={logLevel}
                onChange={(e) => setLogLevel(e.target.value as typeof logLevel)}
              >
                <option value="all">Все строки</option>
                <option value="ok">Успех (+)</option>
                <option value="err">Ошибки (!)</option>
                <option value="warn">Предупреждения (−)</option>
                <option value="info">Инфо</option>
              </select>
              <input
                className="input"
                style={{ flex: 1, minWidth: 140 }}
                title="Показать только строки с этим текстом"
                placeholder="Поиск по логу…"
                value={logText}
                onChange={(e) => setLogText(e.target.value)}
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
            <div
              className="terminal"
              id="index-log"
              ref={logRef}
              style={{ maxHeight: "calc(100vh - 280px)" }}
            >
              {filteredLog.length
                ? filteredLog.map((line, i) => (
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
                : status?.log?.length
                  ? "Под фильтр ничего не попало."
                  : "Лог появится здесь после запуска индексации."}
            </div>
          </div>
        </div>
      </div>

      {/* --- Окно экспорта чанков (поверх вкладки, с крестиком) --- */}
      {exportOpen && (
        <div className="modal-backdrop" onClick={() => !exporting && setExportOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <span>Экспорт чанков в JSON</span>
              <button
                className="modal-close"
                title="Закрыть"
                aria-label="Закрыть окно экспорта"
                disabled={exporting}
                onClick={() => setExportOpen(false)}
              >
                ×
              </button>
            </div>
            <div className="modal-body" style={{ padding: 16 }}>
              <h3 className="card-title">Что экспортировать</h3>
              {collections === null ? (
                <p className="hint">Загружаю список коллекций…</p>
              ) : collections.length === 0 ? (
                <p className="hint">Коллекций нет.</p>
              ) : (
                collections.map((c) => (
                  <label
                    key={c.name}
                    className="check-row"
                    title="Выбери, какие коллекции выгружать (можно несколько)"
                  >
                    <input
                      type="checkbox"
                      checked={selectedCollections.includes(c.name)}
                      onChange={() => toggleCollection(c.name)}
                    />
                    <span className="mono">{c.name}</span>
                    <span className="muted small">
                      {c.pointsCount} точек{c.dim ? ` · dim ${c.dim}` : ""}
                    </span>
                  </label>
                ))
              )}
              <label
                className="check-row"
                style={{ marginTop: 6 }}
                title="Включить сами векторы: файл больше, зато импорт без пересчёта"
              >
                <input
                  type="checkbox"
                  checked={withVectors}
                  onChange={(e) => setWithVectors(e.target.checked)}
                />
                <span>включить векторы</span>
                <span className="muted small">
                  файл сильно больше, зато база восстановится без пересчёта
                </span>
              </label>

              <h3 className="card-title" style={{ marginTop: 16 }}>
                Куда сохранить
              </h3>
              <label className="check-row" title="Сохранить в папку загрузок (путь определяется сам)">
                <input
                  type="radio"
                  name="export-dest"
                  checked={destMode === "downloads"}
                  onChange={() => setDestMode("downloads")}
                />
                <span>В загрузки</span>
                <span className="muted small mono">{downloadsDir || "(определяется автоматически)"}</span>
              </label>
              <label className="check-row" title="Сохранить в постоянную папку — она запомнится">
                <input
                  type="radio"
                  name="export-dest"
                  checked={destMode === "custom"}
                  onChange={() => setDestMode("custom")}
                />
                <span>В свою папку</span>
              </label>
              {destMode === "custom" && (
                <div className="row" style={{ paddingLeft: 24, marginBottom: 6 }}>
                  <input
                    className="input mono"
                    title="Постоянная папка для экспорта"
                    readOnly
                    value={customPath}
                    placeholder="папка не выбрана"
                  />
                  <button className="btn small" title="Выбрать папку" onClick={() => setBrowserTarget("custom")}>
                    Выбрать
                  </button>
                </div>
              )}
              <label className="check-row" title="Указать папку только для этого экспорта">
                <input
                  type="radio"
                  name="export-dest"
                  checked={destMode === "path"}
                  onChange={() => setDestMode("path")}
                />
                <span>Указать путь</span>
              </label>
              {destMode === "path" && (
                <div className="row" style={{ paddingLeft: 24, marginBottom: 6 }}>
                  <input
                    className="input mono"
                    title="Разовый путь: папка для этой выгрузки"
                    value={oneOffPath}
                    onChange={(e) => setOneOffPath(e.target.value)}
                    placeholder="D:\backup\rag"
                  />
                  <button className="btn small" title="Выбрать папку" onClick={() => setBrowserTarget("path")}>
                    Выбрать
                  </button>
                </div>
              )}

              <div className="row" style={{ marginTop: 14 }}>
                <button
                  className="btn primary"
                  title="Выгрузить выбранные коллекции в JSON-файлы"
                  onClick={() => void runExport()}
                  disabled={exporting}
                >
                  {exporting ? <span className="spinner" /> : "Начать"}
                </button>
                {exporting && <span className="small muted">Выгружаю…</span>}
              </div>

              {exportError && (
                <p className="small" style={{ color: "var(--err)", marginBottom: 0 }}>
                  {exportError}
                </p>
              )}
              {exportResult && (
                <div style={{ marginTop: 12 }}>
                  <h3 className="card-title">Готово</h3>
                  {exportResult.files.map((f) => (
                    <div
                      key={f.file}
                      className="small mono"
                      style={{ wordBreak: "break-all", marginBottom: 6 }}
                    >
                      {f.file}
                      <br />
                      <span className="muted">
                        {f.chunks} кусков · {formatBytes(f.bytes)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="modal-foot">
              <span className="crumb">
                {exportResult?.destinationDir ?? "Формат: JSON (raghive-chunks v1)"}
              </span>
              <button className="btn small" onClick={() => setExportOpen(false)} disabled={exporting}>
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Браузер папок поверх окна экспорта: выбор «своей папки» или разового пути. */}
      {browserTarget && (
        <FolderBrowser
          initialPath={browserTarget === "custom" ? customPath : oneOffPath}
          onPick={(picked) => {
            if (browserTarget === "custom") setCustomPath(picked);
            else setOneOffPath(picked);
            setBrowserTarget(null);
          }}
          onClose={() => setBrowserTarget(null)}
        />
      )}

      {/* Окно импорта чанков. */}
      {importOpen && (
        <ImportModal
          onClose={() => setImportOpen(false)}
          onStarted={() => setImportOpen(false)}
        />
      )}
    </div>
  );
}
