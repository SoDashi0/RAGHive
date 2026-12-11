// =============================================================================
// components/tabs/AutoIndexTab.tsx — «Авто»: автоиндексация.
//
// Два ВЗАИМОИСКЛЮЧАЮЩИХ режима (включение одного гасит второй):
//   * «по изменениям» — серверный вотчер следит за папками-источниками;
//   * «по расписанию»  — индексация каждые N минут/часов/дней.
//
// Вкладка показывает живой статус (опрос /api/auto-index раз в 3 сек),
// переключает режимы и настраивает паузу/интервал.
// Вотчер и таймер живут на сервере, пока запущено приложение, даже если
// эта вкладка закрыта в браузере.
// =============================================================================

"use client";

import { dateLocale, t } from "@/lib/i18n";

import { useCallback, useEffect, useState } from "react";
import { ConfigResponse, fetchJson } from "../lib-client";

/** Ответ GET /api/auto-index (см. lib/watcher.ts). */
interface AutoIndexStatus {
  mode: "off" | "changes" | "schedule";
  running: boolean;
  watchedPaths: string[];
  pendingChanges: number;
  debounceMs: number;
  intervalMs: number;
  nextRunAt?: string;
  lastTriggeredAt?: string;
  error?: string;
}

/** 5400000 -> «1 ч. 30 мин.» */
function formatInterval(ms: number): string {
  if (ms <= 0) return "—";
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms % 86_400_000) / 3_600_000);
  const minutes = Math.round((ms % 3_600_000) / 60_000);
  const parts: string[] = [];
  if (days) parts.push(`${days} ${t("дн.")}`);
  if (hours) parts.push(`${hours} ${t("ч.")}`);
  if (minutes) parts.push(`${minutes} ${t("мин.")}`);
  return parts.join(" ") || `0 ${t("мин.")}`;
}

export function AutoIndexTab({
  config,
  reload,
}: {
  config: ConfigResponse | null;
  reload: () => void;
}) {
  const [status, setStatus] = useState<AutoIndexStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await fetchJson<AutoIndexStatus>("/api/auto-index"));
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  // Живой статус: пока вкладка открыта, обновляем раз в 3 секунды.
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 3000);
    return () => clearInterval(timer);
  }, [refresh]);

  /** Сохранить правку конфига (режим, пауза, интервал). */
  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fetchJson("/api/config", { method: "PUT", body: JSON.stringify(body) });
      reload();
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /**
   * Переключить режим. Ключевое: всегда шлём ОБА флага, поэтому включение
   * одного автоматически выключает другой. "off" гасит оба.
   */
  function setMode(next: "changes" | "schedule" | "off") {
    void patch({
      autoIndex: {
        enabled: next === "changes",
        schedule: { enabled: next === "schedule" },
      },
    });
  }

  if (!config) return <div className="empty">{t("Загрузка…")}</div>;
  const changesOn = config.autoIndex.enabled;
  const scheduleOn = config.autoIndex.schedule.enabled;

  return (
    <div>
      {/* --- Два взаимоисключающих режима --- */}
      <div className="card">
        <h3 className="card-title">{t("Режим автоиндексации")}</h3>
        <p className="hint" style={{ marginTop: 0 }}>
          {t("Один режим за раз: включаешь один — второй выключается сам.")}
        </p>

        <div className="row between" style={{ marginBottom: 16 }}>
          <div style={{ paddingRight: 16 }}>
            <div className="small" style={{ fontWeight: 600 }}>
              {t("По изменениям файлов")}
            </div>
            <div className="hint">
              {t("Следит за папками-источниками и запускает индексацию после правок (с паузой).")}
            </div>
          </div>
          <button
            className={`switch ${changesOn ? "on" : ""}`}
            title={t("Слежение за папками: индексация после правок файлов (расписание при этом гаснет)")}
            aria-label={t("Переключить режим по изменениям")}
            aria-pressed={changesOn}
            disabled={busy}
            onClick={() => setMode(changesOn ? "off" : "changes")}
          />
        </div>

        <div className="row between">
          <div style={{ paddingRight: 16 }}>
            <div className="small" style={{ fontWeight: 600 }}>
              {t("По расписанию")}
            </div>
            <div className="hint">{t("Индексирует через равные промежутки времени.")}</div>
          </div>
          <button
            className={`switch ${scheduleOn ? "on" : ""}`}
            title={t("Индексация по таймеру (слежение за файлами при этом гаснет)")}
            aria-label={t("Переключить режим по расписанию")}
            aria-pressed={scheduleOn}
            disabled={busy}
            onClick={() => setMode(scheduleOn ? "off" : "schedule")}
          />
        </div>

        {scheduleOn && (
          <div className="row" style={{ marginTop: 12, gap: 10, flexWrap: "wrap" }}>
            <div className="field" style={{ marginBottom: 0, width: 120 }}>
              <label>{t("Каждые")}</label>
              <input
                className="input mono"
                title={t("Через сколько единиц времени запускать индексацию")}
                type="number"
                min={1}
                defaultValue={config.autoIndex.schedule.every}
                onBlur={(e) => {
                  const v = Math.max(1, Math.floor(Number(e.target.value) || 1));
                  if (v !== config.autoIndex.schedule.every) {
                    void patch({ autoIndex: { schedule: { every: v } } });
                  }
                }}
              />
            </div>
            <div className="field" style={{ marginBottom: 0, width: 140 }}>
              <label>{t("Единица")}</label>
              <select
                className="input"
                title={t("Единица интервала: минуты, часы или дни")}
                value={config.autoIndex.schedule.unit}
                onChange={(e) => void patch({ autoIndex: { schedule: { unit: e.target.value } } })}
              >
                <option value="minutes">{t("минуты")}</option>
                <option value="hours">{t("часы")}</option>
                <option value="days">{t("дни")}</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* --- Живой статус --- */}
      <div className="card">
        <h3 className="card-title">{t("Статус")}</h3>
        {status ? (
          <>
            <div className="row" style={{ marginBottom: 8, flexWrap: "wrap" }}>
              <span className={`badge ${status.mode === "off" ? "warn" : "ok"}`}>
                <span className="dot" />{" "}
                {status.mode === "off"
                  ? t("Выключено")
                  : status.mode === "changes"
                    ? t("По изменениям")
                    : t("По расписанию: каждые {every}", {
                        every: formatInterval(status.intervalMs),
                      })}
              </span>
              {status.pendingChanges > 0 && (
                <span className="badge warn">
                  <span className="dot" /> {t("изменений в очереди: {n}", { n: status.pendingChanges })}
                </span>
              )}
            </div>
            {status.watchedPaths.map((p) => (
              <div key={p} className="mono small" style={{ wordBreak: "break-all" }}>
                ▸ {p}
              </div>
            ))}
            {status.mode === "schedule" && status.nextRunAt && (
              <p className="small muted" style={{ margin: "8px 0 0" }}>
                {t("Следующий запуск")}: {new Date(status.nextRunAt).toLocaleString(dateLocale())}
              </p>
            )}
            <p className="small muted" style={{ margin: "8px 0 0" }}>
              {status.mode === "changes"
                ? t("Пауза после изменения: {sec} с", {
                    sec: (status.debounceMs / 1000).toFixed(0),
                  })
                : ""}
              {status.lastTriggeredAt
                ? `${status.mode === "changes" ? " · " : ""}${t("последний автозапуск: {time}", {
                    time: new Date(status.lastTriggeredAt).toLocaleTimeString(dateLocale()),
                  })}`
                : ""}
            </p>
            {status.error && (
              <p className="small" style={{ color: "var(--err)", marginBottom: 0 }}>
                {status.error}
              </p>
            )}
          </>
        ) : (
          <p className="hint" style={{ margin: 0 }}>
            {t("Проверяю…")}
          </p>
        )}
        <p className="hint" style={{ marginBottom: 0 }}>
          {t("Работает, пока запущено приложение (start.bat / npm start). Прогресс индексации виден на вкладке «Индексация».")}
        </p>
      </div>

      {/* --- Пауза нужна только режиму «по изменениям» --- */}
      {changesOn && (
        <div className="card">
          <h3 className="card-title">{t("Настройка режима «по изменениям»")}</h3>
          <div className="field" style={{ maxWidth: 260, marginBottom: 0 }}>
            <label>{t("Пауза после изменения, секунд")}</label>
            <input
              className="input mono"
              title={t("Сколько ждать тишины после последней правки перед запуском индексации")}
              type="number"
              min={1}
              defaultValue={Math.round(config.autoIndex.debounceMs / 1000)}
              onBlur={(e) => {
                const sec = Math.max(1, Number(e.target.value) || 3);
                if (sec * 1000 !== config.autoIndex.debounceMs) {
                  void patch({ autoIndex: { debounceMs: sec * 1000 } });
                }
              }}
            />
            <div className="hint">
              {t("Чем больше пауза, тем реже индексация при массовой правке файлов.")}
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="card" style={{ color: "var(--err)" }}>
          {error}
        </div>
      )}
    </div>
  );
}
