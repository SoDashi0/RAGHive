// =============================================================================
// components/VersionBadge.tsx - the badge at the bottom of the menu:
// version + update.
//
// "Update" checks GitHub (git fetch) and, if a new version exists, offers
// "Update now" (git pull --ff-only + npm install when needed).
// The built-in Next indicator in that corner is disabled (next.config.ts).
//
// The check message fades out by itself after 10 seconds when there is no
// update, or immediately when the version (the left part) is clicked.
// =============================================================================

"use client";

import { useEffect, useRef, useState } from "react";
import { fetchJson } from "./lib-client";
import { t } from "@/lib/i18n";

interface UpdateInfo {
  currentVersion: string;
  behind: number;
  ahead: number;
  dirty: boolean;
  canUpdate: boolean;
  message: string;
}

/** How many milliseconds the message stays when no action is needed. */
const AUTO_HIDE_MS = 10_000;
/** Hide animation duration (must match the CSS). */
const HIDE_ANIM_MS = 380;

export function VersionBadge({ compact = false }: { compact?: boolean }) {
  const [version, setVersion] = useState("…");
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [hiding, setHiding] = useState(false);
  const [busy, setBusy] = useState<"check" | "apply" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const autoHideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideAnimTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The version loads right away (no git fetch).
  useEffect(() => {
    void fetchJson<{ version: string }>("/api/version")
      .then((r) => setVersion(r.version))
      .catch(() => setVersion("?"));
    return () => {
      if (autoHideTimer.current) clearTimeout(autoHideTimer.current);
      if (hideAnimTimer.current) clearTimeout(hideAnimTimer.current);
    };
  }, []);

  /** Smoothly hide the message (version click or timer). */
  function beginHide() {
    if (autoHideTimer.current) {
      clearTimeout(autoHideTimer.current);
      autoHideTimer.current = null;
    }
    setHiding(true);
    if (hideAnimTimer.current) clearTimeout(hideAnimTimer.current);
    hideAnimTimer.current = setTimeout(() => {
      setInfo(null);
      setHiding(false);
    }, HIDE_ANIM_MS);
  }

  /** Schedule auto-hide when nothing is required from the user. */
  function scheduleAutoHide(canUpdate: boolean) {
    if (autoHideTimer.current) clearTimeout(autoHideTimer.current);
    if (!canUpdate) autoHideTimer.current = setTimeout(beginHide, AUTO_HIDE_MS);
  }

  /** Check whether a new version exists on GitHub. */
  async function check() {
    setBusy("check");
    setError(null);
    setInfo(null);
    setHiding(false);
    // Also stop an unfinished hide animation so it cannot wipe the new result.
    if (autoHideTimer.current) clearTimeout(autoHideTimer.current);
    if (hideAnimTimer.current) clearTimeout(hideAnimTimer.current);
    try {
      const data = await fetchJson<UpdateInfo>("/api/update/check");
      setInfo(data);
      scheduleAutoHide(data.canUpdate);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  /** Apply the update. */
  async function apply() {
    setBusy("apply");
    setError(null);
    try {
      const res = await fetchJson<{ updated: boolean; message: string }>("/api/update/apply", {
        method: "POST",
      });
      setInfo((prev) => (prev ? { ...prev, canUpdate: false, message: res.message } : prev));
      scheduleAutoHide(false);
      // package.json may have changed - re-read the version.
      void fetchJson<{ version: string }>("/api/version")
        .then((r) => setVersion(r.version))
        .catch(() => undefined);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  // In the collapsed menu only the version is shown (no room for the button).
  if (compact) {
    return (
      <div className="version-compact mono small" title={`RAGHive v${version}`}>
        v{version}
      </div>
    );
  }

  return (
    <div className="version-badge">
      <button className="version-text mono small" title={t("Скрыть сообщение")} onClick={beginHide}>
        v{version}
      </button>
      <button
        className="btn small"
        title={t("Проверить новые версии на GitHub")}
        onClick={() => void check()}
        disabled={busy !== null}
      >
        {busy === "check" ? <span className="spinner" /> : t("Обновиться")}
      </button>

      {info && (
        <div className={`version-info ${hiding ? "hiding" : ""}`}>
          <div className="small" style={{ color: info.canUpdate ? "var(--warn)" : "var(--muted)" }}>
            {info.message}
          </div>
          {info.canUpdate && (
            <button
              className="btn primary small"
              style={{ marginTop: 6 }}
              onClick={() => void apply()}
              disabled={busy !== null}
            >
              {busy === "apply" ? <span className="spinner" /> : t("Обновить сейчас")}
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
