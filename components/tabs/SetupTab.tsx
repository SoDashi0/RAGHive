// =============================================================================
// components/tabs/SetupTab.tsx - Start: setting up the environment from scratch.
//
// Shows checks from /api/setup/status as blocks:
//   green with a check - ready;
//   red                - critical, RAG in opencode will not work without it;
//   yellow             - optional (e.g. Ollama when a cloud key is used).
//
// Where possible there is a "do it for me" button: the console downloads the
// installer (its windows are shown by the installer itself), starts Qdrant,
// downloads an Ollama model, writes MCP into opencode.json and restarts opencode.
// =============================================================================

"use client";

import { t } from "@/lib/i18n";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchJson } from "../lib-client";

interface SetupCheck {
  id: string;
  title: string;
  level: "critical" | "optional";
  ok: boolean;
  detail: string;
  hint?: string;
  action?: string;
}

interface SetupStatus {
  checks: SetupCheck[];
  allCriticalOk: boolean;
  nodeVersion: string;
  mcp: { path: string | null; configured: boolean };
  logTail?: string;
}

/** Ollama embedding model options: from light to heavy. */
const MODEL_OPTIONS = [
  { id: "nomic-embed-text", size: "~275 МБ", note: "самая лёгкая и быстрая" },
  { id: "mxbai-embed-large", size: "~670 МБ", note: "средняя, качество выше" },
  { id: "qwen3-embedding:4b", size: "~2.5 ГБ", note: "лучшее качество, но тяжёлая" },
];

const ACTION_LABELS: Record<string, string> = {
  "docker-install": "Установить Docker Desktop",
  "docker-start": "Запустить Docker Desktop",
  "qdrant-start": "Поднять Qdrant",
  "ollama-install": "Установить Ollama",
  "mcp-write": "Записать за меня",
  "opencode-open": "Открыть opencode",
};

/** Button label for an action (goto:... -> "Go"). */
function actionLabel(action?: string): string {
  if (!action) return "";
  if (action.startsWith("goto:")) return t("Перейти");
  return t(ACTION_LABELS[action] ?? action);
}

export function SetupTab({ onGo }: { onGo: (tab: string) => void }) {
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Ollama model choice and MCP write options.
  const [model, setModel] = useState(MODEL_OPTIONS[0].id);
  /** Custom Ollama model: the user types the name (ollama pull <name>). */
  const [customModel, setCustomModel] = useState("");
  const [mcpPath, setMcpPath] = useState("");
  const [restartOpencode, setRestartOpencode] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setStatus(await fetchJson<SetupStatus>("/api/setup/status"));
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Install progress: a light poll of /api/setup/activity every 2 seconds.
  const [activities, setActivities] = useState<
    {
      id: "docker" | "ollama";
      kind: "model" | "installer";
      percent: number | null;
      detail: string;
      done: boolean;
    }[]
  >([]);
  /** Finished progress bars the user dismissed (by block id). */
  const [dismissed, setDismissed] = useState<Record<string, boolean>>({});
  const lastDone = useRef<Record<string, boolean>>({});
  useEffect(() => {
    let alive = true;
    async function poll() {
      try {
        const res = await fetchJson<{
          activities: {
            id: "docker" | "ollama";
            kind: "model" | "installer";
            percent: number | null;
            detail: string;
            done: boolean;
          }[];
        }>("/api/setup/activity");
        if (!alive) return;
        setActivities(res.activities);
        // New progress is shown again after the old one is dismissed.
        setDismissed((prev) => {
          const next = { ...prev };
          for (const a of res.activities) if (!a.done) next[a.id] = false;
          return next;
        });
        // Just finished -> re-read the checks (the model appears in the list).
        for (const a of res.activities) {
          if (a.done && !lastDone.current[a.id]) void refresh();
          lastDone.current[a.id] = a.done;
        }
      } catch {
        // the server is restarting - wait for the next poll
      }
    }
    void poll();
    const timer = setInterval(poll, 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [refresh]);

  /** Run an action (or jump to a tab for goto:...). */
  async function act(action: string, extra: Record<string, unknown> = {}) {
    if (action.startsWith("goto:")) {
      onGo(action.slice(5));
      return;
    }
    setBusy(action);
    setError(null);
    setNotice(null);
    try {
      const res = await fetchJson<{ message?: string }>("/api/setup/action", {
        method: "POST",
        body: JSON.stringify({ action, ...extra }),
      });
      setNotice(res.message ?? t("Готово"));
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      {/* --- Header: overall status --- */}
      <div className={`card ${status?.allCriticalOk ? "setup-all-ok" : ""}`}>
        <div className="row between" style={{ flexWrap: "wrap" }}>
          <div style={{ paddingRight: 16 }}>
            <h3 className="card-title" style={{ marginBottom: 4 }}>
              {t("Начало")}
            </h3>
            <p className="hint" style={{ margin: 0 }}>
              {t("Проверка окружения: что готово, а что надо доделать. Красное — без этого не заработает, жёлтое — необязательно, зелёное с галочкой — готово.")}
            </p>
          </div>
          <div className="row">
            <span className={`badge ${status?.allCriticalOk ? "ok" : status ? "err" : ""}`}>
              <span className="dot" />{" "}
              {status
                ? status.allCriticalOk
                  ? t("Всё готово")
                  : t("Есть незакрытые шаги")
                : t("Проверяю…")}
            </span>
            <button className="btn small" title={t("Перепроверить всё окружение заново")} onClick={() => void refresh()} disabled={busy !== null}>
              {t("Обновить проверки")}
            </button>
          </div>
        </div>
        {notice && (
          <p className="small" style={{ color: "var(--ok)", margin: "10px 0 0" }}>
            {notice}
          </p>
        )}
        {error && (
          <p className="small" style={{ color: "var(--err)", margin: "10px 0 0" }}>
            {error}
          </p>
        )}
      </div>

      {/* --- Блоки проверок --- */}      {status?.checks.map((check) => (
        <div
          key={check.id}
          className={`setup-item ${check.ok ? "ok" : check.level === "critical" ? "bad" : "warn"}`}
        >
          <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
            <div className="row" style={{ gap: 8, minWidth: 0 }}>
              <span className="setup-badge">
                {check.ok ? "✓" : check.level === "critical" ? "!" : "…"}
              </span>
              <b className="small">{check.title}</b>
              {check.level === "optional" && <span className="chip">{t("необязательно")}</span>}
            </div>
            {/* The Ollama and MCP buttons are drawn separately (they have extra fields). */}
            {check.action && check.id !== "ollama" && check.id !== "mcp" && (
              <button
                className="btn small"
                title={t("Выполнить это действие автоматически")}
                disabled={busy !== null}
                onClick={() => void act(check.action!)}
              >
                {busy === check.action ? <span className="spinner" /> : actionLabel(check.action)}
              </button>
            )}
          </div>
          <div className="small muted" style={{ marginTop: 6 }}>
            {t(check.detail)}
          </div>
          {check.hint && <div className="hint">{t(check.hint)}</div>}

          {/* Progress of this very block (Docker, Ollama, etc.). */}
          {activities
            .filter((a) => a.id === check.id && !dismissed[a.id])
            .map((a) => (
              <div key={a.id} style={{ marginTop: 10 }}>
                <div className="row between" style={{ marginBottom: 4 }}>
                  <span className="small muted">
                    {a.kind === "model"
                      ? t("Скачивание модели Ollama")
                      : t("Скачивание установщика")}
                  </span>
                  <span className="row" style={{ gap: 8 }}>
                    <span className="mono small" style={{ color: "var(--gold-2)" }}>
                      {a.done ? "100%" : a.percent !== null ? `${a.percent}%` : "…"}
                    </span>
                    {a.done && (
                      <button
                        className="modal-close"
                        style={{ fontSize: 16 }}
                        title={t("Закрыть прогресс")}
                        aria-label={t("Закрыть прогресс")}
                        onClick={() => setDismissed((prev) => ({ ...prev, [a.id]: true }))}
                      >
                        ×
                      </button>
                    )}
                  </span>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{ width: `${a.done ? 100 : a.percent ?? 3}%` }}
                  />
                </div>
                {a.detail && <div className="hint">{a.detail}</div>}
              </div>
            ))}

          {/* --- Ollama: install (optional) + embedding model choice --- */}
          {check.id === "ollama" && (
            <div style={{ marginTop: 8 }}>
              {!check.ok && (
                <button
                  className="btn small"
                  title={t("Скачать официальный установщик Ollama и открыть его окна (необязательно)")}
                  disabled={busy !== null}
                  onClick={() => void act("ollama-install")}
                  style={{ marginBottom: 8 }}
                >
                  {busy === "ollama-install" ? <span className="spinner" /> : t("Установить Ollama")}
                </button>
              )}
              <div className="small muted" style={{ marginBottom: 2 }}>
                {t("Эмбед-модель на выбор:")}
              </div>
              {MODEL_OPTIONS.map((m) => (
                <label key={m.id} className="check-row">
                  <input
                    type="radio"
                    name="ollama-model"
                    title={t("Какая эмбед-модель Ollama скачается по кнопке ниже")}
                    checked={model === m.id}
                    onChange={() => setModel(m.id)}
                  />
                  <span className="mono">{m.id}</span>
                  <span className="muted small">
                    {t(m.size)} · {t(m.note)}
                  </span>
                </label>
              ))}
              <div className="row" style={{ marginTop: 4 }}>
                <button
                  className="btn small"
                  disabled={busy !== null || !check.ok}
                  onClick={() => void act("ollama-pull", { model })}
                  title={t(check.ok ? "Скачать модель в фоне" : "Сначала установи и запусти Ollama")}
                >
                  {busy === "ollama-pull" ? <span className="spinner" /> : t("Скачать выбранную модель")}
                </button>
                {!check.ok && <span className="hint">{t("Сначала установи и запусти Ollama.")}</span>}
              </div>

              {/* Custom model: any name from the Ollama library (ollama pull <name>). */}
              <div className="row" style={{ marginTop: 6 }}>
                <input
                  className="input mono"
                  placeholder={t("своя модель, например bge-m3")}
                  title={t("Любая модель из библиотеки Ollama: введи имя и нажми «Скачать»")}
                  value={customModel}
                  onChange={(e) => setCustomModel(e.target.value)}
                />
                <button
                  className="btn small"
                  disabled={busy !== null || !check.ok || !customModel.trim()}
                  onClick={() => void act("ollama-pull", { model: customModel.trim() })}
                  title={check.ok ? t("Скачать модель в фоне") : t("Сначала установи и запусти Ollama")}
                >
                  {t("Скачать")}
                </button>
              </div>
            </div>
          )}

          {/* --- MCP: config path + restart --- */}
          {check.id === "mcp" && (
            <div style={{ marginTop: 8 }}>
              <div className="field" style={{ marginBottom: 8 }}>
                <label>{t("Путь к opencode.json (пусто = найти автоматически)")}</label>
                <input
                  className="input mono"
                  title={t("Укажи путь к opencode.json, если автоматический поиск не нашёл нужный")}
                  placeholder={status?.mcp.path ?? "C:\\Users\\<name>\\.config\\opencode\\opencode.json"}
                  value={mcpPath}
                  onChange={(e) => setMcpPath(e.target.value)}
                />
              </div>
              <label className="check-row">
                <input
                  type="checkbox"
                  title={t("После записи конфига opencode будет закрыт и открыт заново")}
                  checked={restartOpencode}
                  onChange={(e) => setRestartOpencode(e.target.checked)}
                />
                <span>{t("перезапустить opencode после записи")}</span>
                <span className="muted small">{t("текущая сессия закроется и откроется снова")}</span>
              </label>
              <button
                className="btn primary small"
                title={t("Вписать MCP-сервер raghive в конфиг opencode (сохранит бэкап .bak)")}
                disabled={busy !== null}
                onClick={() =>
                  void act("mcp-write", {
                    configPath: mcpPath.trim() || undefined,
                    restart: restartOpencode,
                  })
                }
              >
                {busy === "mcp-write" ? <span className="spinner" /> : t("Записать MCP за меня")}
              </button>
              <div className="hint">{t("В конфиг будет добавлено (старый файл сохранится как .bak):")}</div>
              <pre className="terminal" style={{ maxHeight: 140, margin: 0 }}>{`"mcp": {
  "servers": {
    "raghive": {
      "type": "local",
      "command": ["node", "<path>\\\\mcp\\\\search.mjs"],
      "enabled": true
    }
  }
}`}</pre>
            </div>
          )}
        </div>
      ))}

      {/* --- Install/download log --- */}
      {status?.logTail && (
        <div className="card">
          <h3 className="card-title">{t("Лог установки")}</h3>
          <div className="terminal" style={{ maxHeight: 180 }}>
            {status.logTail}
          </div>
        </div>
      )}
    </div>
  );
}
