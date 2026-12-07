// =============================================================================
// components/ImportProgress.tsx — маленькое окно прогресса импорта
// в правом нижнем углу. Живёт на уровне страницы (app/page.tsx), поэтому
// видно его из любой вкладки, а окно импорта после запуска можно закрыть.
//
// Данные берёт из GET /api/import/status (раз в 1.5 секунды):
//   * пока идёт — проценты, полоса, текущий файл, шаги;
//   * кнопки «Пауза/Продолжить» и «Отмена» -> POST /api/import/control;
//   * завершилось — «Всё ок» с итогом, ошибка или «отменено» + крестик.
// =============================================================================

"use client";

import { t } from "@/lib/i18n";

import { useEffect, useState } from "react";
import { fetchJson } from "./lib-client";

interface ImportStatus {
  status: "idle" | "running" | "paused" | "done" | "error" | "cancelled";
  phase: string;
  current: string;
  stepsDone: number;
  stepsTotal: number;
  percent: number;
  filesTotal: number;
  filesDone: number;
  result: {
    collections: string[];
    pointsWritten: number;
    filesImported: number;
    filesFailed: number;
    revectorizedChunks: number;
    manifestUpdated: number;
    errors: { file: string; message: string }[];
  } | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export function ImportProgress() {
  const [state, setState] = useState<ImportStatus | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);

  // Постоянный лёгкий опрос: окно само появится, когда импорт начнётся.
  useEffect(() => {
    let alive = true;
    async function poll() {
      try {
        const data = await fetchJson<ImportStatus>("/api/import/status");
        if (alive) setState(data);
      } catch {
        // Сервер перезапускается — просто подождём следующий опрос.
      }
    }
    void poll();
    const timer = setInterval(poll, 1500);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const active = state?.status === "running" || state?.status === "paused";

  // Новый запуск после того, как окно скрыли, снова показываем.
  useEffect(() => {
    if (active) setHidden(false);
  }, [active]);

  async function control(action: "pause" | "resume" | "cancel") {
    setBusy(true);
    try {
      await fetchJson("/api/import/control", {
        method: "POST",
        body: JSON.stringify({ action }),
      });
    } catch {
      // Следующий опрос покажет фактическое состояние.
    } finally {
      setBusy(false);
    }
  }

  if (!state || state.status === "idle" || hidden) return null;

  return (
    <div className="import-float">
      <div className="row between" style={{ marginBottom: 8 }}>
        <b className="small" style={{ color: "var(--gold-2)", letterSpacing: "0.06em" }}>
          {t("ИМПОРТ ЧАНКОВ")}
        </b>
        {!active && (
          <button
            className="modal-close"
            style={{ fontSize: 18 }}
            title={t("Скрыть окно")}
            aria-label={t("Скрыть окно прогресса")}
            onClick={() => setHidden(true)}
          >
            ×
          </button>
        )}
      </div>

      <div className="progress-track" style={{ marginBottom: 8 }}>
        <div className="progress-fill" style={{ width: `${state.percent}%` }} />
      </div>

      <div className="small muted mono" style={{ marginBottom: 8, wordBreak: "break-all" }}>
        {state.percent}% · {state.phase || "…"}
        {state.current ? (
          <>
            <br />
            {state.current}
          </>
        ) : null}
        {state.stepsTotal > 0 ? (
          <>
            <br />
            {state.stepsDone} / {state.stepsTotal} {t("шагов")} · {t("файлов")} {state.filesDone}/
            {state.filesTotal}
          </>
        ) : null}
      </div>

      {active && (
        <div className="row">
          <button
            className="btn small"
            disabled={busy}
            onClick={() => void control(state.status === "paused" ? "resume" : "pause")}
          >
            {state.status === "paused" ? t("Продолжить") : t("Пауза")}
          </button>
          <button
            className="btn danger small"
            disabled={busy}
            onClick={() => void control("cancel")}
          >
            {t("Отмена")}
          </button>
        </div>
      )}

      {state.status === "done" &&
        (state.result && state.result.filesFailed > 0 ? (
          <div className="small" style={{ color: "var(--warn)" }}>
            {t(
              "Завершено с ошибками: записано {points} точек, файлов с ошибками {failed}. Подробности — в логе сервера.",
              { points: state.result.pointsWritten, failed: state.result.filesFailed },
            )}
          </div>
        ) : (
          <div className="small" style={{ color: "var(--ok)" }}>
            {t("Всё ок: записано {points} точек", { points: state.result?.pointsWritten ?? 0 })}
            {state.result?.collections.length
              ? ` ${t("в")} ${state.result.collections.join(", ")}`
              : ""}.
          </div>
        ))}
      {state.status === "error" && (
        <div className="small" style={{ color: "var(--err)" }}>
          {t("Ошибка:")} {state.error}
        </div>
      )}
      {state.status === "cancelled" && (
        <div className="small" style={{ color: "var(--warn)" }}>
          {t("Отменено. Часть точек могла успеть записаться, манифест не обновлён.")}
        </div>
      )}
    </div>
  );
}
