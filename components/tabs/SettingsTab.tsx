// =============================================================================
// components/tabs/SettingsTab.tsx — «Настройки»: Qdrant, чанкование, danger zone.
// Поля сохраняются по blur (уход с поля) — как в других вкладках, чтобы
// не дёргать API на каждый символ, но и не терять введённое.
// =============================================================================

"use client";

import { useEffect, useState } from "react";
import { CollectionResponse, ConfigResponse, fetchJson } from "../lib-client";
import { FolderBrowser } from "../FolderBrowser";
import { LANGS, Lang, t } from "@/lib/i18n";
import { useLang } from "../LangContext";
import { RestartOpencodeButton, GoToIndexingButton } from "../RestartOpencodeHint";

export function SettingsTab({
  config,
  collection,
  reload,
  onGo,
}: {
  config: ConfigResponse | null;
  collection: CollectionResponse | null;
  reload: () => void;
  /** Переход на другую вкладку (например, в «Индексацию»). */
  onGo: (tab: string) => void;
}) {
  const { lang, setLang } = useLang();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Снимок настроек блоков на момент открытия: если пользователь вернул
  // всё как было, кнопка перезапуска пропадает (перезагружать нечего).
  const [baseline, setBaseline] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    if (!config || baseline) return;
    setBaseline({
      qdrant: JSON.stringify([config.qdrant.url, config.qdrant.collection]),
      chunking: JSON.stringify([config.chunking.size, config.chunking.overlap]),
    });
  }, [config, baseline]);
  /** Отличаются ли настройки блока от исходных? */
  function changed(block: string, value: unknown): boolean {
    if (!baseline) return false;
    return JSON.stringify(value) !== baseline[block];
  }
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRecreate, setConfirmRecreate] = useState(false);
  // Мини-редактор путей кэша OpenCodeRAG: текстовое поле + браузер папок.
  const [browserOpen, setBrowserOpen] = useState(false);
  const [browserStart, setBrowserStart] = useState<string | undefined>(undefined);
  const [browserMode, setBrowserMode] = useState<"cleanup" | "manualBackup" | "autoBackup">("cleanup");
  const [pathsText, setPathsText] = useState("");
  // Копии настроек: ручная и авто-бэкап.
  const [manualBackupPath, setManualBackupPath] = useState("");
  const [autoBackupPath, setAutoBackupPath] = useState("");
  const [backupStatus, setBackupStatus] = useState<{
    nextRunAt?: string;
    lastFile?: string;
    error?: string;
  } | null>(null);
  const [savingBackup, setSavingBackup] = useState(false);

  // Держим текстовое поле в синхронизации с сохранённым конфигом.
  useEffect(() => {
    setPathsText(config?.opencodeCleanup.paths.join("\n") ?? "");
  }, [config?.opencodeCleanup.paths]);

  // Путь авто-бэкапа и статус таймера.
  useEffect(() => {
    setAutoBackupPath(config?.backup?.path ?? "");
  }, [config?.backup?.path]);
  useEffect(() => {
    try {
      setManualBackupPath(localStorage.getItem("raghive:manualBackupPath") ?? "");
    } catch {
      // не критично
    }
    void refreshBackupStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Статус авто-бэкапа (следующий запуск, последний файл). */
  async function refreshBackupStatus() {
    try {
      setBackupStatus(await fetchJson("/api/config/backup"));
    } catch {
      // не критично
    }
  }

  /** Сохранить копию настроек прямо сейчас. */
  async function saveBackupNow() {
    if (!manualBackupPath.trim()) {
      setError(t("Укажи папку для копии настроек"));
      return;
    }
    setSavingBackup(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetchJson<{ file: string }>("/api/config/backup", {
        method: "POST",
        body: JSON.stringify({ path: manualBackupPath }),
      });
      setNotice(`${t("Копия сохранена:")} ${res.file}`);
      try {
        localStorage.setItem("raghive:manualBackupPath", manualBackupPath);
      } catch {
        // не критично
      }
      await refreshBackupStatus();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingBackup(false);
    }
  }

  async function patch(body: Record<string, unknown>) {
    setSaving(true);
    setError(null);
    try {
      await fetchJson("/api/config", { method: "PUT", body: JSON.stringify(body) });
      reload();

    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  /** Перезапустить opencode, чтобы он точно подхватил настройки. */
  async function restartOpencode() {
    await fetchJson("/api/opencode-process", {
      method: "POST",
      body: JSON.stringify({ action: "restart" }),
    });
    // opencode перезапущен -> настройки применены: кнопки в блоках пропадают.
    if (config) {
      setBaseline({
        qdrant: JSON.stringify([config.qdrant.url, config.qdrant.collection]),
        chunking: JSON.stringify([config.chunking.size, config.chunking.overlap]),
      });
    }
  }

  /** Пересоздание коллекции: drop + create под текущий dim, сброс манифеста. */
  async function recreate() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetchJson<{ message: string }>("/api/collection", {
        method: "POST",
        body: JSON.stringify({ action: "recreate" }),
      });
      setNotice(res.message);
      setConfirmRecreate(false);
      reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  /** Сохранить список путей кэша OpenCodeRAG. */
  async function savePaths(paths: string[]) {
    await patch({ opencodeCleanup: { paths } });
  }

  /** Что сделали с выбранной в браузере папкой (зависит от того, откуда открыли). */
  function handlePicked(picked: string) {
    setBrowserOpen(false);
    if (browserMode === "manualBackup") {
      setManualBackupPath(picked);
      return;
    }
    if (browserMode === "autoBackup") {
      setAutoBackupPath(picked);
      void patch({ backup: { path: picked } });
      return;
    }
    if (!config) return;
    if (config.opencodeCleanup.paths.some((p) => p.toLowerCase() === picked.toLowerCase())) {
      return;
    }
    void savePaths([...config.opencodeCleanup.paths, picked]);
  }

  /** Открыть браузер папок (для кэша, ручной копии или авто-бэкапа). */
  function openBrowserAt(
    mode: "cleanup" | "manualBackup" | "autoBackup",
    start?: string,
  ) {
    setBrowserMode(mode);
    setBrowserStart(start);
    setBrowserOpen(true);
  }

  if (!config) return <div className="empty">{t("Загрузка…")}</div>;

  return (
    <div>
      {/* --- Язык интерфейса (выпадающий список) --- */}
      <div className="card">
        <h3 className="card-title">{t("Язык интерфейса")}</h3>
        <div className="field" style={{ maxWidth: 320, marginBottom: 0 }}>
          <select
            className="input"
            title={t("Язык интерфейса")}
            value={lang}
            onChange={(e) => setLang(e.target.value as Lang)}
          >
            {LANGS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
          <div className="hint">
            {t("Русский текст остаётся исходным, английский перевод синхронизируется с ним.")}
          </div>
        </div>
      </div>

      {/* --- Сохранение настроек (ручное и авто) --- */}
      <div className="card">
        <h3 className="card-title">{t("Сохранение настроек")}</h3>
        <p className="small muted" style={{ marginTop: 0 }}>
          {t(
            "Копия data/config.json в JSON-файл. Внимание: в копии есть и ключи API — храни файл аккуратно.",
          )}
        </p>

        {/* Ручная копия: путь + выбор папки + сохранить. */}
        <div className="row" style={{ marginBottom: 10, flexWrap: "wrap" }}>
          <input
            className="input mono"
            style={{ flex: 1, minWidth: 220 }}
            title={t("Папка, куда сохранить копию настроек")}
            placeholder={t("папка для копии")}
            value={manualBackupPath}
            onChange={(e) => setManualBackupPath(e.target.value)}
          />
          <button className="btn small" title={t("Выбрать папку")} onClick={() => openBrowserAt("manualBackup", manualBackupPath)}>
            {t("Выбрать")}
          </button>
          <button
            className="btn primary small"
            title={t("Сохранить копию настроек прямо сейчас")}
            onClick={() => void saveBackupNow()}
            disabled={savingBackup}
          >
            {savingBackup ? <span className="spinner" /> : t("Сохранить сейчас")}
          </button>
        </div>

        {/* Авто-бэкап: тумблер + интервал + папка. */}
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          <button
            className={`switch ${config.backup?.enabled ? "on" : ""}`}
            title={t("Включить или выключить авто-бэкап настроек")}
            aria-pressed={config.backup?.enabled}
            onClick={() => void patch({ backup: { enabled: !config.backup?.enabled } })}
          />
          <span className="small">{t("Авто: каждые")}</span>
          <input
            className="input mono"
            style={{ width: 80 }}
            type="number"
            min={1}
            title={t("Как часто сохранять копию настроек")}
            defaultValue={config.backup?.every ?? 1}
            onBlur={(e) => {
              const v = Math.max(1, Math.floor(Number(e.target.value) || 1));
              if (v !== config.backup?.every) void patch({ backup: { every: v } });
            }}
          />
          <select
            className="input"
            style={{ width: 110 }}
            title={t("Единица интервала: часы или дни")}
            value={config.backup?.unit ?? "days"}
            onChange={(e) => void patch({ backup: { unit: e.target.value } })}
          >
            <option value="hours">{t("часы")}</option>
            <option value="days">{t("дни")}</option>
          </select>
          <input
            className="input mono"
            style={{ flex: 1, minWidth: 200 }}
            title={t("Папка для авто-копий настроек")}
            placeholder={t("папка для авто-копий")}
            value={autoBackupPath}
            onChange={(e) => setAutoBackupPath(e.target.value)}
            onBlur={() => {
              if (autoBackupPath !== config.backup?.path) {
                void patch({ backup: { path: autoBackupPath } });
              }
            }}
          />
          <button className="btn small" title={t("Выбрать папку")} onClick={() => openBrowserAt("autoBackup", autoBackupPath)}>
            {t("Выбрать")}
          </button>
        </div>
        <p className="hint" style={{ marginBottom: 0 }}>
          {t("Файлы называются raghive-settings-ГГГГММДД-ЧЧММСС.json.")}
          {backupStatus?.lastFile ? ` ${t("Последний:")} ${backupStatus.lastFile}.` : ""}
          {backupStatus?.nextRunAt
            ? ` ${t("Следующий авто:")} ${new Date(backupStatus.nextRunAt).toLocaleString()}.`
            : ""}
          {backupStatus?.error ? ` ${t("Ошибка:")} ${backupStatus.error}.` : ""}
        </p>
      </div>

      <div className="card">
        <div className="row between" style={{ marginBottom: 8 }}>
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            Qdrant
          </h3>
          <RestartOpencodeButton show={changed("qdrant", [config.qdrant.url, config.qdrant.collection])} onRestart={restartOpencode} />
        </div>
        <div className="grid-2">
          <div className="field">
            <label>URL</label>
            <input
              className="input mono"
              title={t("Куда консоль обращается за векторами (REST API Qdrant)")}
              defaultValue={config.qdrant.url}
              onBlur={(e) => void patch({ qdrant: { url: e.target.value.trim() } })}
            />
            <div className="hint">{t("Локальный контейнер обычно http://localhost:6333")}</div>
          </div>
          <div className="field">
            <label>{t("Имя коллекции")}</label>
            <input
              className="input mono"
              title={t("В этой коллекции живут векторы: сюда пишет индексация, отсюда читает поиск")}
              defaultValue={config.qdrant.collection}
              onBlur={(e) => void patch({ qdrant: { collection: e.target.value.trim() } })}
            />
            <div className="hint">{t("Сменишь имя — база станет «пустой», старая коллекция останется в Qdrant.")}</div>
          </div>
        </div>
        <div className="field">
          <label>{t("API-ключ Qdrant (если задан в контейнере)")}</label>
          <input
            className="input mono"
            title={t("Если Qdrant запущен с ключом доступа: он уходит в заголовке api-key")}
            type="password"
            placeholder={t("не задан")}
            onBlur={(e) => e.target.value && void patch({ qdrant: { apiKey: e.target.value.trim() } })}
          />
          <div className="hint">{t("Для локального docker-контейнера без ключа — оставь пустым.")}</div>
        </div>
      </div>

      <div className="card">
        <div className="row between" style={{ marginBottom: 8 }}>
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            {t("Чанкование")}
          </h3>
          <GoToIndexingButton show={changed("chunking", [config.chunking.size, config.chunking.overlap])} onGo={() => onGo("indexing")} />
        </div>
        <div className="grid-2">
          <div className="field">
            <label>{t("Размер куска, токенов")}</label>
            <input
              className="input mono"
              title={t("Длина одного куска текста в токенах")}
              type="number"
              defaultValue={config.chunking.size}
              onBlur={(e) => void patch({ chunking: { size: Number(e.target.value) || 1000 } })}
            />
          </div>
          <div className="field">
            <label>{t("Перекрытие, токенов")}</label>
            <input
              className="input mono"
              title={t("Сколько токенов соседние куски делят между собой, чтобы не рвать смысл на границе")}
              type="number"
              defaultValue={config.chunking.overlap}
              onBlur={(e) => void patch({ chunking: { overlap: Number(e.target.value) || 100 } })}
            />
            <div className="hint">
              {t("Оценка: 1 русское слово ≈ 2–3 токена, 1 английское ≈ 1–2. Точное число зависит от модели.")}
              { }{t("Перекрытие должно быть меньше размера куска.")}
            </div>
          </div>
        </div>
        <p className="hint" style={{ marginBottom: 0 }}>
          {t("Изменения действуют со следующей индексации. Уже залитые куски не пересчитываются — при желании сделай «Полную пересборку» на вкладке «Индексация».")}
        </p>
      </div>

      <div className="card">
        <div className="row between" style={{ marginBottom: 8 }}>
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            {t("Чистка кэша OpenCodeRAG")}
          </h3>
          <span className="small muted">
            {t("Сейчас:")}{" "}
            {config.opencodeCleanup.enabled ? (
              <b style={{ color: "var(--ok)" }}>{t("включена")}</b>
            ) : (
              <b>{t("выключена")}</b>
            )}
          </span>
        </div>
        <p className="small muted" style={{ marginTop: 0 }}>
          {t("Эти папки удаляются при «Полной пересборке», если в предупреждении выбрать «Пересобрать и удалить кэш». Нужно, чтобы opencode не отвечал по устаревшей wiki-базе плагина OpenCodeRAG.")}
        </p>

        {/* Верх: ввод вручную. Одна строка = один путь, как и раньше. */}
        <div className="field">
          <label>{t("Пути кэша (по одному на строку)")}</label>
          <textarea
            className="input mono resizable"
            title={t("Один путь на строку: папки кэша, которые можно удалить при полной пересборке")}
            rows={4}
            wrap="off"
            value={pathsText}
            onChange={(e) => setPathsText(e.target.value)}
            onBlur={() => {
              const next = pathsText
                .split("\n")
                .map((s) => s.trim())
                .filter(Boolean);
              if (next.join("\n") !== config.opencodeCleanup.paths.join("\n")) {
                void savePaths(next);
              }
            }}
          />
          <div className="hint">{t("Можно вписать вручную или добавить папку кнопкой ниже.")}</div>
        </div>

        <div className="row" style={{ marginBottom: 10, flexWrap: "wrap" }}>
          <button className="btn small" title={t("Выбрать папку кэша в проводнике")} onClick={() => openBrowserAt("cleanup")}>
            {t("+ Добавить папку")}
          </button>
          <button
            className="btn small"
            title={t("Глобально скрыть или разрешить чистку кэша OpenCodeRAG при пересборке")}
            onClick={() =>
              void patch({ opencodeCleanup: { enabled: !config.opencodeCleanup.enabled } })
            }
          >
            {config.opencodeCleanup.enabled ? t("Выключить чистку") : t("Включить чистку")}
          </button>
        </div>

        {/* Список добавленных путей: клик по пути открывает браузер папок оттуда. */}
        {config.opencodeCleanup.paths.length === 0 ? (
          <div className="empty">{t("Путей к кэшу нет. Добавь папку или впиши путь вручную.")}</div>
        ) : (
          config.opencodeCleanup.paths.map((p) => (
            <div className="source-item" key={p} style={{ padding: "8px 10px", marginBottom: 6 }}>
              <button
                className="source-path mono"
                title={t("Открыть выбор папок отсюда")}
                style={{
                  background: "none",
                  border: "none",
                  color: "var(--text)",
                  cursor: "pointer",
                  textAlign: "left",
                  padding: 0,
                  flex: 1,
                }}
                onClick={() => openBrowserAt("cleanup", p)}
              >
                {p}
              </button>
              <button
                className="btn danger small"
                title={t("Убрать путь из списка")}
                onClick={() =>
                  void savePaths(config.opencodeCleanup.paths.filter((x) => x !== p))
                }
              >
                ×
              </button>
            </div>
          ))
        )}

        {/* Примеры: где кэш лежит по архитектуре OpenCodeRAG. */}
        <div className="hint" style={{ marginTop: 10, lineHeight: 1.7 }}>
          {t("Обычно кэш лежит внутри папки проекта, где запущен opencode:")}
          <br />
          <span className="mono">{t("<папка проекта>\\.opencode\\wiki")}</span> и{" "}
          <span className="mono">{t("<папка проекта>\\.opencode\\rag_db")}</span>
          <br />
          {t("Примеры:")} <span className="mono">{t("C:\\Users\\<имя>\\Documents\\<проект>\\.opencode\\wiki")}</span>,{" "}
          <span className="mono">{t("D:\\проекты\\<проект>\\.opencode\\rag_db")}</span>
          <br />
          {t("Точные пути видны в")} <span className="mono">opencode-rag.json</span> проекта:{" "}
          <span className="mono">vectorStore.path</span> {t("и папка wiki рядом. Глобальный конфиг opencode (")}<span className="mono">{t("C:\\Users\\<имя>\\.config\\opencode")}</span>{t(") удалять не нужно.")}
        </div>

        {browserOpen && (
          <FolderBrowser
            initialPath={browserStart}
            onPick={handlePicked}
            onClose={() => setBrowserOpen(false)}
          />
        )}
      </div>

      <div className="card" style={{ borderColor: "rgba(248,113,113,.35)" }}>
        <h3 className="card-title" style={{ color: "var(--err)" }}>
          Danger zone
        </h3>
        <p className="small muted" style={{ marginTop: 0 }}>
          {t(
            "Пересоздать коллекцию «{name}»: старые векторы удаляются, создаётся новая пустая коллекция под текущий эмбеддер, манифест сбрасывается — все файлы будут переиндексированы. Нужна при смене модели эмбеддингов (dim не совпадает) или если база совсем «заросла».",
            { name: collection?.collection ?? "" },
          )}
        </p>
        {confirmRecreate ? (
          <div className="row">
            <span className="small" style={{ color: "var(--warn)" }}>
              {t("Векторы будут удалены безвозвратно. Точно?")}
            </span>
            <button className="btn danger small" title={t("Удалить все векторы и создать коллекцию заново")} onClick={() => void recreate()} disabled={saving}>
              {t("Да, пересоздать")}
            </button>
            <button className="btn small" title={t("Ничего не делать")} onClick={() => setConfirmRecreate(false)}>
              {t("Отмена")}
            </button>
          </div>
        ) : (
          <button className="btn danger small" title={t("Очистить коллекцию и манифест: нужна при смене модели эмбеддера")} onClick={() => setConfirmRecreate(true)}>
            {t("Пересоздать коллекцию")}
          </button>
        )}
        {notice && (
          <p className="small" style={{ color: "var(--ok)", marginTop: 8, marginBottom: 0 }}>
            {notice}
          </p>
        )}
      </div>

      {error && <div className="card" style={{ color: "var(--err)" }}>{error}</div>}
      {saving && <p className="hint">{t("Сохранение…")}</p>}
    </div>
  );
}
