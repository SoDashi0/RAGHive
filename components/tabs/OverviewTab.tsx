// =============================================================================
// components/tabs/OverviewTab.tsx — «Обзор»: состояние базы одним экраном.
// Показывает то, ради чего всё делается: сколько точек в Qdrant, под какую
// модель они посчитаны, что было при последней индексации.
// =============================================================================

"use client";

import { t } from "@/lib/i18n";

import { CollectionResponse, ConfigResponse, HealthResponse, StatusResponse } from "../lib-client";
import { HotkeysCard } from "../HotkeysCard";

export function OverviewTab({
  health,
  status,
  collection,
  config,
  reload,
  onGo,
  hotkeys,
  onHotkeysChange,
}: {
  health: HealthResponse | null;
  status: StatusResponse | null;
  collection: CollectionResponse | null;
  config: ConfigResponse | null;
  reload: () => void;
  onGo: (tab: string) => void;
  hotkeys: Record<string, string> | null;
  onHotkeysChange: (next: Record<string, string>) => void;
}) {
  const meta = collection?.meta;
  const lastReport = status?.report;

  return (
    <div>
      {/* --- Ключевые цифры --- */}
      <div className="grid-3">
        <div className="card">
          <div className="stat-num">{collection?.exists ? (collection.pointsCount ?? 0) : "—"}</div>
          <div className="stat-label">{t("точек в коллекции")} «{collection?.collection}»</div>
        </div>
        <div className="card">
          <div className="stat-num">{collection?.exists ? collection.dim ?? "—" : "—"}</div>
          <div className="stat-label">{t("размерность векторов (dim)")}</div>
        </div>
        <div className="card">
          <div className="stat-num" style={{ fontSize: 18, paddingTop: 6 }}>
            {meta ? `${meta.provider} / ${meta.model}` : "—"}
          </div>
          <div className="stat-label">{t("модель, под которую создана коллекция")}</div>
        </div>
      </div>

      {/* --- Предупреждение о несовпадении модели --- */}
      {meta && collection?.dim && meta.dim !== collection.dim && (
        <div className="card" style={{ borderColor: "rgba(251,191,36,.4)" }}>
          <div className="card-title" style={{ color: "var(--warn)" }}>
            {t("Отпечаток модели не совпадает")}
          </div>
          <p className="muted small" style={{ marginTop: 0 }}>
            {t("Коллекция создана под")} <b>{meta.provider}/{meta.model}</b> (dim={meta.dim}),{" "}
            {t("а текущий эмбеддер даёт dim")}={collection.dim}.{" "}
            {t("Поиск будет врать. Пересоздай коллекцию в «Настройках» и запусти полную индексацию.")}
          </p>
        </div>
      )}

      {/* --- Проблемы окружения --- */}
      {health && (!health.qdrant.ok || health.embedding.ok === false) && (
        <div className="card" style={{ borderColor: "rgba(248,113,113,.4)" }}>
          <div className="card-title" style={{ color: "var(--err)" }}>
            {t("Окружение не готово")}
          </div>
          <ul className="muted small" style={{ margin: 0, paddingLeft: 18 }}>
            {!health.qdrant.ok && (
              <li>
                {t("Qdrant не отвечает")} ({health.qdrant.url}). {t("Подними")}: <code>docker start qdrant</code>
              </li>
            )}
            {health.embedding.ok === false && <li>{t("Эмбеддер")}: {health.embedding.error}</li>}
          </ul>
        </div>
      )}

      {/* --- Итог последней индексации --- */}
      <div className="card">
        <div className="row between">
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            {t("Последняя индексация")}
          </h3>
          <div className="row">
            <button className="btn small" title={t("Перечитать состояние базы и конфиг")} onClick={reload}>
              {t("Обновить")}
            </button>
            <button className="btn primary small" title={t("Перейти к запуску индексации")} onClick={() => onGo("indexing")}>
              {t("Индексировать")}
            </button>
          </div>
        </div>
        {lastReport ? (
          <p className="small muted" style={{ marginBottom: 0 }}>
            {(lastReport.durationMs / 1000).toFixed(1)} {t("с")} ·{" "}
            {lastReport.fullRebuild ? t("полная пересборка") : t("инкрементально")} · {t("обновлено")}{" "}
            <b style={{ color: "var(--gold-2)" }}>{lastReport.filesUpdated}</b> · {t("пропущено")}{" "}
            <b>{lastReport.filesSkipped}</b> {t("· удалено")} <b>{lastReport.filesDeleted}</b> · {t("кусков")}{" "}
            <b>{lastReport.chunksAdded}</b>
            {lastReport.errors.length > 0 && (
              <span style={{ color: "var(--err)" }}> · {t("ошибок")} {lastReport.errors.length}</span>
            )}
          </p>
        ) : (
          <p className="muted small" style={{ marginBottom: 0 }}>
            {t("Ещё не запускалась. Начни с вкладки «Папки», если база пустая.")}
          </p>
        )}
      </div>

      {/* --- База: короткие цифры + путь в веб-панель Qdrant --- */}
      <div className="card">
        <div className="row between" style={{ marginBottom: 10 }}>
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            {t("База")}
          </h3>
          <button
            className="btn small"
            title={t("Открыть веб-панель Qdrant (список коллекций) в браузере")}
            onClick={() =>
              window.open(
                `${health?.qdrant.url ?? "http://localhost:6333"}/dashboard#/collections`,
                "_blank",
              )
            }
          >
            <svg
              width={14}
              height={14}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              style={{ marginRight: 6 }}
            >
              <ellipse cx="12" cy="6" rx="7" ry="3" />
              <path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" />
              <path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" />
            </svg>
            Qdrant
          </button>
        </div>
        <div className="grid-3">
          <div>
            <div className="stat-num" style={{ fontSize: 22 }}>
              {config?.sources.length ?? "—"}
            </div>
            <div className="stat-label">{t("источников")}</div>
          </div>
          <div>
            <div className="stat-num" style={{ fontSize: 22 }}>
              {collection?.collection ?? "—"}
            </div>
            <div className="stat-label">{t("активная коллекция")}</div>
          </div>
          <div>
            <div className="stat-num" style={{ fontSize: 22 }}>
              {lastReport?.filesTotal ?? "—"}
            </div>
            <div className="stat-label">{t("файлов в последнем прогоне")}</div>
          </div>
        </div>
      </div>

      {/* Горячие клавиши: можно переназначить или сбросить. */}
      {hotkeys && <HotkeysCard hotkeys={hotkeys} onChange={onHotkeysChange} />}
    </div>
  );
}
