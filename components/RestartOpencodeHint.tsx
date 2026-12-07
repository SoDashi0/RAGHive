// =============================================================================
// components/RestartOpencodeHint.tsx — «настройки изменены, перезапустить opencode?»
//
// Появляется ТОЛЬКО после того, как пользователь что-то поменял (флаг show).
// Честный текст: большинство настроек opencode подхватывает сам при следующем
// запросе, но если что-то не применилось — кнопка перезапускает его.
// Перезапуск убивает текущую сессию opencode (она откроется снова), поэтому
// есть подтверждение.
// =============================================================================

"use client";

import { useState } from "react";
import { t } from "@/lib/i18n";

export function RestartOpencodeHint({
  show,
  onRestart,
}: {
  show: boolean;
  /** Перезапустить opencode (POST /api/opencode-process { action: "restart" }). */
  onRestart: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!show) return null;

  return (
    <div className="card" style={{ borderColor: "var(--gold-border)" }}>
      <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
        <div style={{ paddingRight: 16 }}>
          <div className="small" style={{ fontWeight: 600 }}>
            {t("Настройки изменены")}
          </div>
          <div className="hint" style={{ marginBottom: 0 }}>
            {t(
              "opencode подхватит их при следующем запросе. Если что-то не применилось — перезапусти его (текущая сессия закроется и откроется снова).",
            )}
          </div>
        </div>
        {confirming ? (
          <div className="row" style={{ flexWrap: "wrap" }}>
            <span className="small" style={{ color: "var(--warn)" }}>
              {t("Сессия закроется. Точно?")}
            </span>
            <button
              className="btn danger small"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  await onRestart();
                } catch (err) {
                  setError((err as Error).message);
                } finally {
                  setBusy(false);
                  setConfirming(false);
                }
              }}
            >
              {busy ? <span className="spinner" /> : t("Да, перезапустить")}
            </button>
            <button className="btn small" onClick={() => setConfirming(false)}>
              {t("Отмена")}
            </button>
          </div>
        ) : (
          <button className="btn primary small" onClick={() => setConfirming(true)}>
            {t("Перезапустить opencode")}
          </button>
        )}
      </div>
      {error && (
        <p className="small" style={{ color: "var(--err)", marginBottom: 0 }}>
          {error}
        </p>
      )}
    </div>
  );
}
