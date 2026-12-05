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

import { Fragment, useCallback, useEffect, useState } from "react";
import {
  CleanupResponse,
  CollectionResponse,
  fetchJson,
  HistoryResponse,
  StatusResponse,
} from "../lib-client";

export function IndexingTab({
  status,
  collection,
  reloadStatus,
}: {
  status: StatusResponse | null;
  collection: CollectionResponse | null;
  reloadStatus: () => void;
}) {
  const [busy, setBusy] = useState<"start" | "fullClean" | "fullKeep" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmFull, setConfirmFull] = useState(false);
  const [cleanup, setCleanup] = useState<CleanupResponse | null>(null);
  const [cleanupError, setCleanupError] = useState<string | null>(null);
  /** Подсказка в панели пересборки (например, «укажи путь к кэшу»). */
  const [panelNotice, setPanelNotice] = useState<string | null>(null);
  /** Журнал прошлых прогонов + настройки хранения. */
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  /** id раскрытой записи журнала (null = все свёрнуты). */
  const [openEntry, setOpenEntry] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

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

  async function start(fullRebuild: boolean, cleanOpenCode = false) {
    setBusy(fullRebuild ? (cleanOpenCode ? "fullClean" : "fullKeep") : "start");
    setError(null);
    try {
      await fetchJson("/api/index", {
        method: "POST",
        body: JSON.stringify({ fullRebuild, cleanOpenCode }),
      });
      setConfirmFull(false);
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

  return (
    <div>
      {/* --- Кнопки запуска --- */}
      <div className="card">
        <div className="row between">
          <div>
            <h3 className="card-title" style={{ marginBottom: 0 }}>
              Запуск
            </h3>
            <p className="hint" style={{ marginBottom: 0 }}>
              Инкрементальный запуск пропускает неизменённые файлы — обычно он занимает секунды.
            </p>
          </div>
          <div className="row">
            {running ? (
              <button className="btn danger" onClick={() => void cancel()} disabled={busy !== null}>
                {busy === "cancel" ? <span className="spinner" /> : "Остановить"}
              </button>
            ) : (
              <>
                <button className="btn primary" onClick={() => void start(false)} disabled={busy !== null}>
                  {busy === "start" ? <span className="spinner" /> : "Индексировать"}
                </button>
                <button
                  className="btn"
                  onClick={() => setConfirmFull((v) => !v)}
                  disabled={busy !== null}
                >
                  Полная пересборка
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
            <button className="btn danger" onClick={startWithCleanup} disabled={busy !== null}>
              {busy === "fullClean" ? <span className="spinner" /> : "Пересобрать и удалить кэш"}
            </button>
            <button
              className="btn primary"
              onClick={() => void start(true, false)}
              disabled={busy !== null}
            >
              {busy === "fullKeep" ? <span className="spinner" /> : "Пересобрать без удаления"}
            </button>
            <button className="btn small" onClick={() => setConfirmFull(false)} disabled={busy !== null}>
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

      {/* --- Лог-терминал --- */}
      <div className="card">
        <h3 className="card-title">Лог</h3>
        <div className="terminal" id="index-log">
          {status?.log?.length
            ? status.log.map((line, i) => (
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
            : "Лог появится здесь после запуска индексации."}
        </div>
      </div>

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
                <button className="btn small" onClick={() => setConfirmClear(false)}>
                  Отмена
                </button>
              </>
            ) : (
              <button className="btn small" onClick={() => setConfirmClear(true)}>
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
                {history.entries.map((e) => (
                  <Fragment key={e.id}>
                    <tr
                      className="history-row"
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
        ) : (
          <div className="empty">Пока пусто — прогонов ещё не было.</div>
        )}

        <p className="hint" style={{ marginBottom: 0, marginTop: 10 }}>
          Файл истории: <span className="mono">{history?.path ?? "data\\history.json"}</span> —
          обычный JSON, можно просто забрать файл.
        </p>
      </div>
    </div>
  );
}
