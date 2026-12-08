// =============================================================================
// components/tabs/SourcesTab.tsx — «Папки»: выбор того, что индексируем.
//
// Источником может быть ПАПКА (обходим рекурсивно с фильтрами) или ОДИН
// КОНКРЕТНЫЙ ФАЙЛ (он индексируется целиком, фильтры не применяются).
// Путь выбирается обычным виндовым проводником: диалог показывает сервер
// (он на той же машине), см. POST /api/fs/native.
// =============================================================================

"use client";

import { t } from "@/lib/i18n";
import { AutoIndexTab } from "./AutoIndexTab";

import { useState } from "react";
import { ConfigResponse, fetchJson } from "../lib-client";

/** Человекочитаемый размер. */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} ${t("Б")}`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} ${t("КБ")}`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} ${t("МБ")}`;
}

/** Итог проверки источника (ответ /api/sources/scan). */
interface ScanResult {
  exists: boolean;
  files: number;
  bytes: number;
  byExtension: Record<string, number>;
}

export function SourcesTab({
  config,
  reload,
}: {
  config: ConfigResponse | null;
  reload: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState<"folder" | "file" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Результаты «Посчитать файлы» по id источника.
  const [scanning, setScanning] = useState<string | null>(null);
  const [scanResults, setScanResults] = useState<Record<string, ScanResult>>({});

  /** Посчитать, что реально попадёт в базу из источника. */
  async function scanSourceCard(source: ConfigResponse["sources"][number]) {
    setScanning(source.id);
    setError(null);
    try {
      const res = await fetchJson<ScanResult>("/api/sources/scan", {
        method: "POST",
        body: JSON.stringify({ source }),
      });
      setScanResults((prev) => ({ ...prev, [source.id]: res }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setScanning(null);
    }
  }

  /** Сохранить список источников целиком. */
  async function saveSources(sources: ConfigResponse["sources"]) {
    setSaving(true);
    setError(null);
    try {
      await fetchJson("/api/config", {
        method: "PUT",
        body: JSON.stringify({ sources }),
      });
      reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  /** Открыть виндовый проводник и добавить папку или файл как источник. */
  async function addSource(kind: "folder" | "file") {
    if (!config) return;
    setPicking(kind);
    setError(null);
    try {
      const res = await fetchJson<{ path: string | null }>("/api/fs/native", {
        method: "POST",
        body: JSON.stringify({ type: kind }),
      });
      if (!res.path) return; // пользователь закрыл окно
      if (config.sources.some((s) => s.path.toLowerCase() === res.path!.toLowerCase())) {
        setError(t("Этот путь уже добавлен"));
        return;
      }
      await saveSources([
        ...config.sources,
        {
          id: "src_" + Math.random().toString(36).slice(2, 10),
          path: res.path,
          kind,
          extensions: [".txt", ".md", ".json", ".jsonl", ".docx", ".pdf"],
          excludeDirPrefixes: [],
        },
      ]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPicking(null);
    }
  }

  if (!config) return <div className="empty">{t("Загрузка…")}</div>;

  return (
    <div>
      <div className="card">
        <div className="row between" style={{ marginBottom: 8 }}>
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            {t("Источники")} ({config.sources.length})
          </h3>
          <div className="row">
            <button
              className="btn primary small"
              onClick={() => void addSource("folder")}
              disabled={saving || picking !== null}
              title={t("Открыть виндовый проводник и выбрать папку")}
            >
              {picking === "folder" ? <span className="spinner" /> : t("+ Добавить папку")}
            </button>
            <button
              className="btn small"
              onClick={() => void addSource("file")}
              disabled={saving || picking !== null}
              title={t("Открыть виндовый проводник и выбрать один файл")}
            >
              {picking === "file" ? <span className="spinner" /> : t("+ Добавить файл")}
            </button>
          </div>
        </div>
        <p className="hint" style={{ marginBottom: 0 }}>
          {t("Папка индексируется целиком (с выбранными расширениями), отдельный файл — как есть. Повторная индексация обновляет только изменённые файлы.")}
        </p>
      </div>

      {error && <div className="card" style={{ color: "var(--err)" }}>{error}</div>}

      {config.sources.map((source, i) => {
        const kind = source.kind ?? "folder";
        return (
          <div className="card" key={source.id}>
            <div className="row between" style={{ marginBottom: 10 }}>
              <div className="row" style={{ minWidth: 0 }}>
                <span className="chip" style={{ flex: "none" }}>
                  {kind === "file" ? t("файл") : t("папка")}
                </span>
                <div className="source-path">{source.path}</div>
              </div>
              <button
                className="btn danger small"
                title={t("Убрать источник")}
                aria-label={t("Убрать источник")}
                onClick={() => void saveSources(config.sources.filter((s) => s.id !== source.id))}
              >
                ×
              </button>
            </div>

            {kind === "file" ? (
              <p className="hint" style={{ marginBottom: 0 }}>
                {t("Выбран один файл: расширения и исключения не применяются, он индексируется целиком.")}
              </p>
            ) : (
              <div className="grid-2">
                <div className="field">
                  <label>{t("Расширения файлов (через запятую)")}</label>
                  <input
                    className="input mono"
                    title={t("Какие расширения читать в этой папке (через запятую, например .txt, .md, .pdf)")}
                    value={source.extensions.join(", ")}
                    onChange={(e) => {
                      const next = [...config.sources];
                      next[i] = {
                        ...source,
                        extensions: e.target.value
                          .split(",")
                          .map((s) => s.trim().toLowerCase())
                          .filter(Boolean),
                      };
                      // Обновляем локально; сохранение — по кнопке ниже, чтобы не дёргать API на каждый символ.
                    }}
                    onBlur={() => void saveSources(config.sources)}
                  />
                </div>
                <div className="field">
                  <label>{t("Исключить имена с префиксом (через запятую)")}</label>
                  <input
                    className="input mono"
                    title={t("Префиксы имён папок и файлов, которые пропускать при обходе (через запятую)")}
                    value={source.excludeDirPrefixes.join(", ")}
                    onChange={(e) => {
                      const next = [...config.sources];
                      next[i] = {
                        ...source,
                        excludeDirPrefixes: e.target.value
                          .split(",")
                          .map((s) => s.trim().toLowerCase())
                          .filter(Boolean),
                      };
                    }}
                    onBlur={() => void saveSources(config.sources)}
                  />
                  <div className="hint">{t("Например: node_modules, .git, tmp")}</div>
                </div>
              </div>
            )}

            {/* Что реально попадёт в базу: файлы, размер, расширения. */}
            <div className="row" style={{ marginTop: 10, flexWrap: "wrap" }}>
              <button
                className="btn small"
                title={t("Проверить, что попадёт в базу: файлы, размер, расширения")}
                onClick={() => void scanSourceCard(source)}
                disabled={scanning !== null}
              >
                {scanning === source.id ? <span className="spinner" /> : t("Посчитать файлы")}
              </button>
              {scanResults[source.id] && (
                <span className="small muted">
                  {scanResults[source.id].exists
                    ? `${scanResults[source.id].files} ${t("файлов")} · ${formatBytes(scanResults[source.id].bytes)}` +
                      Object.entries(scanResults[source.id].byExtension)
                        .map(([ext, n]) => ` · ${ext}: ${n}`)
                        .join("")
                    : t("путь не найден")}
                </span>
              )}
            </div>
          </div>
        );
      })}

      {config.sources.length === 0 && (
        <div className="empty">
          {t("Источников пока нет. Добавь папку или отдельный файл — например, свою лору.")}
        </div>
      )}

      {/* --- Автоиндексация: слежение за источниками или расписание --- */}
      <AutoIndexTab config={config} reload={reload} />
    </div>
  );
}
