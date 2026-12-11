// =============================================================================
// components/FolderBrowser.tsx - modal folder browser.
//
// Why not just <input type="file" webkitdirectory>:
//   browsers expose a folder's contents but NOT its path (security).
//   We need the path for server-side indexing.
//   So disk navigation is done by the server (GET /api/fs), and this window
//   just draws the list and remembers the picked folder.
// =============================================================================

"use client";

import { t } from "@/lib/i18n";

import { useCallback, useEffect, useState } from "react";

interface FsResponse {
  path: string;
  parent: string | null;
  entries: { name: string; path: string }[];
  drives?: string[];
}

export function FolderBrowser({
  onPick,
  onClose,
  initialPath,
}: {
  onPick: (path: string) => void;
  onClose: () => void;
  /** Folder to open at (without it - the root/drive list). */
  initialPath?: string;
}) {
  const [current, setCurrent] = useState<FsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  /** Open a folder (path=null => show roots/drives). */
  const open = useCallback(async (path?: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const url = path ? `/api/fs?path=${encodeURIComponent(path)}` : "/api/fs";
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? t("Ошибка навигации"));
      setCurrent(data as FsResponse);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void open(initialPath ?? null);
  }, [open, initialPath]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">{t("Выбери папку для индексации")}</div>
        <div className="modal-body">
          {loading && (
            <div className="empty">
              <span className="spinner" /> {t("Загрузка…")}
            </div>
          )}
          {error && <div className="empty" style={{ color: "var(--err)" }}>{error}</div>}
          {current && !loading && (
            <>
              {/* Drives - only at the root (Windows) */}
              {current.drives && current.drives.length > 0 && (
                <>
                  {current.drives.map((drive) => (
                    <button key={drive} className="dir-row" onClick={() => void open(drive)}>
                      <span className="icon">{t("[Д]")}</span> {drive}
                    </button>
                  ))}
                </>
              )}
              {/* Up one level */}
              {current.parent !== null && (
                <button className="dir-row" onClick={() => void open(current.parent)}>
                  <span className="icon">↑</span> {t("На уровень выше")}
                </button>
              )}
              {/* Folders inside */}
              {current.entries.map((entry) => (
                <button key={entry.path} className="dir-row" onClick={() => void open(entry.path)}>
                  <span className="icon">▸</span> {entry.name}
                </button>
              ))}
              {current.entries.length === 0 && !current.parent && !current.drives?.length && (
                <div className="empty">{t("Папок нет")}</div>
              )}
            </>
          )}
        </div>
        <div className="modal-foot">
          <span className="crumb">{current?.path || t("Корень")}</span>
          <span className="row">
            <button className="btn small" onClick={onClose}>
              {t("Отмена")}
            </button>
            <button
              className="btn primary small"
              disabled={!current?.path}
              onClick={() => current && onPick(current.path)}
            >
              {t("Выбрать эту папку")}
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}
