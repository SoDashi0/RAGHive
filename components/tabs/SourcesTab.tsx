// =============================================================================
// components/tabs/SourcesTab.tsx — «Папки»: выбор того, что индексируем.
//
// Источником может быть ПАПКА (обходим рекурсивно с фильтрами) или ОДИН
// КОНКРЕТНЫЙ ФАЙЛ (он индексируется целиком, фильтры не применяются).
// Путь выбирается обычным виндовым проводником: диалог показывает сервер
// (он на той же машине), см. POST /api/fs/native.
// =============================================================================

"use client";

import { useState } from "react";
import { ConfigResponse, fetchJson } from "../lib-client";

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
        setError("Этот путь уже добавлен");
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

  if (!config) return <div className="empty">Загрузка…</div>;

  return (
    <div>
      <div className="card">
        <div className="row between" style={{ marginBottom: 8 }}>
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            Источники ({config.sources.length})
          </h3>
          <div className="row">
            <button
              className="btn primary small"
              onClick={() => void addSource("folder")}
              disabled={saving || picking !== null}
              title="Открыть виндовый проводник и выбрать папку"
            >
              {picking === "folder" ? <span className="spinner" /> : "+ Добавить папку"}
            </button>
            <button
              className="btn small"
              onClick={() => void addSource("file")}
              disabled={saving || picking !== null}
              title="Открыть виндовый проводник и выбрать один файл"
            >
              {picking === "file" ? <span className="spinner" /> : "+ Добавить файл"}
            </button>
          </div>
        </div>
        <p className="hint" style={{ marginBottom: 0 }}>
          Папка индексируется целиком (с выбранными расширениями), отдельный файл — как есть.
          Повторная индексация обновляет только изменённые файлы.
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
                  {kind === "file" ? "файл" : "папка"}
                </span>
                <div className="source-path">{source.path}</div>
              </div>
              <button
                className="btn danger small"
                title="Убрать источник"
                aria-label="Убрать источник"
                onClick={() => void saveSources(config.sources.filter((s) => s.id !== source.id))}
              >
                ×
              </button>
            </div>

            {kind === "file" ? (
              <p className="hint" style={{ marginBottom: 0 }}>
                Выбран один файл: расширения и исключения не применяются, он индексируется целиком.
              </p>
            ) : (
              <div className="grid-2">
                <div className="field">
                  <label>Расширения файлов (через запятую)</label>
                  <input
                    className="input mono"
                    title="Какие расширения читать в этой папке (через запятую, например .txt, .md, .pdf)"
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
                  <label>Исключить имена с префиксом (через запятую)</label>
                  <input
                    className="input mono"
                    title="Префиксы имён папок и файлов, которые пропускать при обходе (через запятую)"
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
                  <div className="hint">Например: node_modules, .git, tmp</div>
                </div>
              </div>
            )}
          </div>
        );
      })}

      {config.sources.length === 0 && (
        <div className="empty">
          Источников пока нет. Добавь папку или отдельный файл — например, свою лору.
        </div>
      )}
    </div>
  );
}
