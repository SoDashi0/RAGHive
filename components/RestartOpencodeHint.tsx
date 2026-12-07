// =============================================================================
// components/RestartOpencodeHint.tsx — компактная кнопка «Перезапустить opencode».
//
// Ставится в шапку КОНКРЕТНОГО блока настроек (справа от заголовка) и видна,
// только если в этом блоке что-то поменяли: пользователь сразу видит, что
// именно требует перезапуска. Подтверждение есть, потому что перезапуск
// закрывает текущую сессию opencode (она откроется снова).
// =============================================================================

"use client";

import { useState } from "react";
import { t } from "@/lib/i18n";

export function RestartOpencodeButton({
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

  if (confirming) {
    return (
      <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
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
        {error && (
          <span className="small" style={{ color: "var(--err)" }}>
            {error}
          </span>
        )}
      </span>
    );
  }

  return (
    <button
      className="btn small restart-btn"
      title={t("Чтобы opencode точно подхватил изменения из этого блока, его нужно перезапустить (сессия откроется снова)")}
      onClick={() => setConfirming(true)}
    >
      ↻ {t("Перезапустить opencode")}
    </button>
  );
}

/** Кнопка-переход: изменения применятся после новой индексации. */
export function GoToIndexingButton({ show, onGo }: { show: boolean; onGo: () => void }) {
  if (!show) return null;
  return (
    <button
      className="btn small restart-btn"
      title={t(
        "Изменения применятся после новой индексации: перейди туда и запусти её (opencode при индексации закроется и откроется сам)",
      )}
      onClick={onGo}
    >
      → {t("Перейти в индексацию")}
    </button>
  );
}