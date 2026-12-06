// =============================================================================
// components/VersionBadge.tsx — плашка в левом нижнем углу: версия + обновление.
//
// Она position: fixed, поэтому не уезжает при прокрутке.
// «Обновить RAGHive» проверяет GitHub (git fetch), и если есть новая версия,
// предлагает «Обновить сейчас» (git pull --ff-only + npm install при нужде).
// Встроенный индикатор Next в этом углу отключён (next.config.ts).
// =============================================================================

"use client";

import { useEffect, useState } from "react";
import { fetchJson } from "./lib-client";

interface UpdateInfo {
  currentVersion: string;
  behind: number;
  ahead: number;
  dirty: boolean;
  canUpdate: boolean;
  message: string;
}

export function VersionBadge() {
  const [version, setVersion] = useState("…");
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [busy, setBusy] = useState<"check" | "apply" | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Версия — сразу при загрузке страницы (без git fetch).
  useEffect(() => {
    void fetchJson<{ version: string }>("/api/version")
      .then((r) => setVersion(r.version))
      .catch(() => setVersion("?"));
  }, []);

  /** Проверить, есть ли новая версия на GitHub. */
  async function check() {
    setBusy("check");
    setError(null);
    setInfo(null);
    try {
      setInfo(await fetchJson<UpdateInfo>("/api/update/check"));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  /** Применить обновление. */
  async function apply() {
    setBusy("apply");
    setError(null);
    try {
      const res = await fetchJson<{ updated: boolean; message: string }>("/api/update/apply", {
        method: "POST",
      });
      setInfo((prev) => (prev ? { ...prev, canUpdate: false, message: res.message } : prev));
      // Могли обновиться файлы package.json — перечитаем версию.
      void fetchJson<{ version: string }>("/api/version")
        .then((r) => setVersion(r.version))
        .catch(() => undefined);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="version-badge">
      <div className="row between" style={{ gap: 10 }}>
        <span className="mono small" style={{ color: "var(--gold-2)" }}>
          v{version}
        </span>
        <button
          className="btn small"
          title="Проверить новые версии на GitHub"
          onClick={() => void check()}
          disabled={busy !== null}
        >
          {busy === "check" ? <span className="spinner" /> : "Обновить RAGHive"}
        </button>
      </div>

      {info && (
        <div>
          <div
            className="small"
            style={{ color: info.canUpdate ? "var(--warn)" : "var(--muted)", marginTop: 6 }}
          >
            {info.message}
          </div>
          {info.canUpdate && (
            <button
              className="btn primary small"
              style={{ marginTop: 6 }}
              onClick={() => void apply()}
              disabled={busy !== null}
            >
              {busy === "apply" ? <span className="spinner" /> : "Обновить сейчас"}
            </button>
          )}
        </div>
      )}
      {error && (
        <div className="small" style={{ color: "var(--err)", marginTop: 6 }}>
          {error}
        </div>
      )}
    </div>
  );
}
