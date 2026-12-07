// =============================================================================
// components/VersionBadge.tsx — плашка в левом нижнем углу: версия + обновление.
//
// Она position: fixed, поэтому не уезжает при прокрутке.
// «Обновить RAGHive» проверяет GitHub (git fetch), и если есть новая версия,
// предлагает «Обновить сейчас» (git pull --ff-only + npm install при нужде).
// Встроенный индикатор Next в этом углу отключён (next.config.ts).
//
// Сообщение о проверке плавно скрывается само через 10 секунд, если обновы нет,
// или сразу по клику на версию (левую часть плашки).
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

/** Сколько миллисекунд сообщение висит, если действия не требуется. */
const AUTO_HIDE_MS = 10_000;
/** Длительность анимации скрытия (должна совпадать с CSS). */
const HIDE_ANIM_MS = 380;

export function VersionBadge({ compact = false }: { compact?: boolean }) {
  const [version, setVersion] = useState("…");
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [hiding, setHiding] = useState(false);
  const [busy, setBusy] = useState<"check" | "apply" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const autoHideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideAnimTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Версия — сразу при загрузке страницы (без git fetch).
  useEffect(() => {
    void fetchJson<{ version: string }>("/api/version")
      .then((r) => setVersion(r.version))
      .catch(() => setVersion("?"));
    return () => {
      if (autoHideTimer.current) clearTimeout(autoHideTimer.current);
      if (hideAnimTimer.current) clearTimeout(hideAnimTimer.current);
    };
  }, []);

  /** Плавно убрать сообщение (клик по версии или таймер). */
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

  /** Запланировать автоскрытие, если от пользователя ничего не требуется. */
  function scheduleAutoHide(canUpdate: boolean) {
    if (autoHideTimer.current) clearTimeout(autoHideTimer.current);
    if (!canUpdate) autoHideTimer.current = setTimeout(beginHide, AUTO_HIDE_MS);
  }

  /** Проверить, есть ли новая версия на GitHub. */
  async function check() {
    setBusy("check");
    setError(null);
    setInfo(null);
    setHiding(false);
    // Гасим и незакончившуюся анимацию скрытия, чтобы она не стёрла новый результат.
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

  /** Применить обновление. */
  async function apply() {
    setBusy("apply");
    setError(null);
    try {
      const res = await fetchJson<{ updated: boolean; message: string }>("/api/update/apply", {
        method: "POST",
      });
      setInfo((prev) => (prev ? { ...prev, canUpdate: false, message: res.message } : prev));
      scheduleAutoHide(false);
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

  // В свёрнутом меню показываем только версию (для кнопки обновления нет места).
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
