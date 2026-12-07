// =============================================================================
// components/tabs/SearchTab.tsx — «Поиск»: песочница + настройки выдачи.
//
// Сверху — тестовый поиск (тот же /api/search, что у MCP в opencode):
//   * «максимальный вес по запросу» — лучший score среди кандидатов;
//   * «отсечка» и «отсеяно» — что именно отбросили настройки.
// Результаты показываем ПЛИТКОЙ в отдельном скроллящемся блоке фиксированной
// высоты: 25 кусков не растягивают страницу, а плитку можно открыть целиком.
// Ниже — детальные настройки: лимит, порог, умная отсечка и гибридный поиск
// (смысл + точные слова). Всё это действует и на rag_search в opencode.
// =============================================================================

"use client";

import { t } from "@/lib/i18n";

import { useEffect, useState } from "react";
import { CollectionsResponse, ConfigResponse, SearchResponse, fetchJson } from "../lib-client";
import { RestartOpencodeButton } from "../RestartOpencodeHint";

/** Ползунок с подписью: значение применяется по отпусканию (или уходу фокуса). */
function SliderRow({
  label,
  hint,
  tooltip,
  display,
  min,
  max,
  step,
  value,
  onChange,
  onCommit,
}: {
  label: string;
  hint: string;
  /** Всплывающая подсказка (title) на самом ползунке. */
  tooltip?: string;
  display: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  onCommit: (v: number) => void;
}) {
  return (
    <div className="field" style={{ marginBottom: 16 }}>
      <div className="row between">
        <label style={{ marginBottom: 0 }}>{t(label)}</label>
        <span className="mono small" style={{ color: "var(--gold-2)" }}>
          {display}
        </span>
      </div>
      <input
        className="range"
        type="range"
        title={tooltip ? t(tooltip) : undefined}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
        onBlur={(e) => onCommit(Number(e.target.value))}
      />
      <div className="hint">{t(hint)}</div>
    </div>
  );
}

/** Иконка открытой папки. */
function OpenFolderIcon() {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v1H3z" />
      <path d="M3 10h17l-2.2 8.2a2 2 0 0 1-1.9 1.4H5a2 2 0 0 1-2-2z" />
    </svg>
  );
}

/** Открыть папку с найденным файлом в проводнике (через локальный сервер). */
async function openInExplorer(source: string, relPath: string): Promise<void> {
  try {
    await fetchJson("/api/open-path", {
      method: "POST",
      body: JSON.stringify({ source, relPath }),
    });
  } catch {
    // Не критично: проводник мог не открыться, файл всё равно виден по пути.
  }
}

export function SearchTab({ config, reload }: { config: ConfigResponse | null; reload: () => void }) {
  const [query, setQuery] = useState("");
  const [collection, setCollection] = useState("");
  const [collections, setCollections] = useState<CollectionsResponse["collections"] | null>(null);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Индекс раскрытой плитки (null = ничего не раскрыто). */
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  // Локальные значения ползунков: во время перетаскивания обновляем их,
  // а в конфиг пишем только по отпусканию, чтобы не дёргать API на каждый пиксель.
  const [limit, setLimit] = useState(6);
  const [minScore, setMinScore] = useState(0.3);
  const [smartOn, setSmartOn] = useState(false);
  const [ratio, setRatio] = useState(0.7);
  const [gap, setGap] = useState(0.1);
  // Гибридный поиск: режим (выкл / A / B) и баланс «смысл ↔ слова».
  const [hybridMode, setHybridMode] = useState<"off" | "a" | "b">("off");
  const [hybridWeight, setHybridWeight] = useState(0.6);
  // Снимок настроек блоков на момент открытия: если пользователь вернул
  // всё как было, кнопка перезапуска пропадает (перезагружать нечего).
  const [baseline, setBaseline] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    if (!config || baseline) return;
    setBaseline({
      retrieval: JSON.stringify([
        config.retrieval.limit,
        config.retrieval.minScore,
        config.retrieval.smartCutoff,
      ]),
      hybrid: JSON.stringify(config.retrieval.hybrid),
    });
  }, [config, baseline]);
  /** Отличаются ли настройки блока от исходных? */
  function changed(block: string, value: unknown): boolean {
    if (!baseline) return false;
    return JSON.stringify(value) !== baseline[block];
  }

  // После сохранения конфиг перечитывается — синхронизируем локальные значения.
  useEffect(() => {
    if (!config) return;
    setLimit(config.retrieval.limit);
    setMinScore(config.retrieval.minScore);
    setSmartOn(config.retrieval.smartCutoff.enabled);
    setRatio(config.retrieval.smartCutoff.relativeRatio);
    setGap(config.retrieval.smartCutoff.absoluteGap);
    setHybridMode(config.retrieval.hybrid.mode);
    setHybridWeight(config.retrieval.hybrid.weight);
  }, [config]);

  /** Сохранить правку настроек. */
  async function patch(body: Record<string, unknown>) {
    setError(null);
    try {
      await fetchJson("/api/config", { method: "PUT", body: JSON.stringify(body) });
      reload();
    } catch (err) {
      setError((err as Error).message);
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
        retrieval: JSON.stringify([
          config.retrieval.limit,
          config.retrieval.minScore,
          config.retrieval.smartCutoff,
        ]),
        hybrid: JSON.stringify(config.retrieval.hybrid),
      });
    }
  }

  // Список коллекций Qdrant: в какой «векторной базе» искать.
  useEffect(() => {
    void fetchJson<CollectionsResponse>("/api/collections")
      .then((r) => setCollections(r.collections))
      .catch(() => setCollections([]));
  }, []);

  // По умолчанию выбираем коллекцию, настроенную в консоли.
  useEffect(() => {
    if (!collections?.length) return;
    setCollection((prev) => {
      if (prev && collections.some((c) => c.name === prev)) return prev;
      const preferred = config?.qdrant.collection;
      if (preferred && collections.some((c) => c.name === preferred)) return preferred;
      return collections[0].name;
    });
  }, [collections, config]);

  const selectedCollection = collections?.find((c) => c.name === collection);

  async function search() {
    if (!query.trim()) return;
    setLoading(true);
    setError(null);
    setOpenIndex(null);
    try {
      const params = new URLSearchParams({ q: query });
      if (collection) params.set("collection", collection);
      setResult(await fetchJson<SearchResponse>(`/api/search?${params.toString()}`));
    } catch (err) {
      setError((err as Error).message);
      setResult(null);
    } finally {
      setLoading(false);
    }
  }

  const opened = openIndex !== null ? result?.results[openIndex] : undefined;

  return (
    <div>
      {/* --- Тестовый поиск --- */}
      <div className="card">
        <div className="field">
          <label>{t("Запрос по смыслу (не по словам — по значению)")}</label>
          <div className="row">
            <input
              id="search-input"
              className="input"
              title={t("Вопрос своими словами: поиск идёт по смыслу, а не по точным словам")}
              placeholder={t("Например: как настроить резервное копирование?")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void search()}
            />
            <button
              className="btn primary"
              title={t("Найти похожие куски в выбранной коллекции")}
              onClick={() => void search()}
              disabled={loading || !query.trim()}
            >
              {loading ? <span className="spinner" /> : t("Найти")}
            </button>
          </div>
        </div>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <div className="field" style={{ flex: 1, marginBottom: 0, minWidth: 260 }}>
            <label>{t("Коллекция")}</label>
            <select className="input" value={collection} onChange={(e) => setCollection(e.target.value)}>
              {collections === null && <option value="">{t("Загружаю…")}</option>}
              {collections?.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
              {collections?.length === 0 && <option value="">{t("Коллекций нет")}</option>}
            </select>
            {/* Серая справка: пишем то, что реально знаем.
                Папки-источники известны только для текущей коллекции консоли. */}
            {selectedCollection && (
              <div className="hint">
                {selectedCollection.pointsCount} {t("точек")}
                {selectedCollection.dim ? ` · dim ${selectedCollection.dim}` : ""}
                {config && selectedCollection.name === config.qdrant.collection && config.sources.length > 0
                  ? ` · ${t("источники:")} ${config.sources.map((s) => s.path).join(", ")}`
                  : ""}
              </div>
            )}
          </div>
        </div>

        {result && (
          <p className="small muted" style={{ margin: "14px 0 0" }}>
            {t("Максимальный вес по запросу:")}{" "}
            <b className="mono" style={{ color: "var(--gold-2)" }}>
              {result.maxScore.toFixed(3)}
            </b>
            {result.hybrid !== "off" && (
              <>
                {" · "}{t("лучший по словам:")} <span className="mono">{result.maxLexical.toFixed(2)}</span>
              </>
            )}
            {" · "}{t("отсечка:")} <span className="mono">{result.cutoff.toFixed(3)}</span>
            {" · "}{t("отсеяно кусков:")} {result.dropped}
          </p>
        )}
        {result?.note && (
          <p className="hint" style={{ margin: "4px 0 0", color: "var(--warn)" }}>
            {result.note}
          </p>
        )}
      </div>

      {error && (
        <div className="card" style={{ color: "var(--err)" }}>
          {error}
        </div>
      )}

      {/* --- Результаты: отдельный скроллящийся блок, страницу не растягивает --- */}
      {result && (
        <div className="card">
          <div className="row between" style={{ marginBottom: 10 }}>
            <h3 className="card-title" style={{ marginBottom: 0 }}>
              {t("Результаты ({n})", { n: result.results.length })}
            </h3>
            <span className="hint">{t("нажми на плитку, чтобы рассмотреть полностью")}</span>
          </div>
          {result.results.length === 0 ? (
            <div className="empty">
              {t("Ничего не прошло отсечку. Максимальный вес {score} — попробуй снизить порог ниже этого значения.", {
                score: result.maxScore.toFixed(3),
              })}
            </div>
          ) : (
            <div className="results-scroll">
              <div className="result-grid">
                {result.results.map((r, i) => (
                  <div
                    key={i}
                    className="tile"
                    role="button"
                    tabIndex={0}
                    title={t("Открыть кусок целиком")}
                    onClick={() => setOpenIndex(i)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setOpenIndex(i);
                      }
                    }}
                  >
                    <div className="row between" style={{ marginBottom: 4 }}>
                      <span className="score-num" style={{ minWidth: 0, textAlign: "left" }}>
                        {r.score.toFixed(3)}
                      </span>
                      <span className="result-path" style={{ fontSize: 11, flex: 1, textAlign: "right", marginRight: 6 }}>
                        {r.relPath}
                      </span>
                      <button
                        className="tile-action"
                        title={t("Открыть папку с файлом в проводнике")}
                        aria-label={t("Открыть в проводнике")}
                        onClick={(e) => {
                          e.stopPropagation();
                          void openInExplorer(r.source, r.relPath);
                        }}
                      >
                        <OpenFolderIcon />
                      </button>
                    </div>
                    {result.hybrid !== "off" && (
                      <div className="hint" style={{ margin: "0 0 4px" }}>
                        {t("смысл {dense} · слова {lex}", {
                          dense: r.denseScore.toFixed(2),
                          lex: r.lexicalScore.toFixed(2),
                        })}
                      </div>
                    )}
                    <div className="tile-text">{r.text}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* --- Детальные настройки выдачи --- */}
      <div className="card">
        <div className="row between" style={{ marginBottom: 8 }}>
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            {t("Настройки выдачи")}
          </h3>
          <RestartOpencodeButton show={changed("retrieval", [config?.retrieval.limit, config?.retrieval.minScore, config?.retrieval.smartCutoff])} onRestart={restartOpencode} />
        </div>
        <p className="hint" style={{ marginTop: 0 }}>
          {t("Действуют и на эту вкладку, и на инструмент rag_search в opencode (MCP).")}
        </p>

        <SliderRow
          label="Максимум кусков"
          display={`${limit}`}
          tooltip="Сколько кусков максимум вернуть из базы"
          min={1}
          max={50}
          step={1}
          value={limit}
          onChange={setLimit}
          onCommit={(v) => {
            if (config && v !== config.retrieval.limit) void patch({ retrieval: { limit: v } });
          }}
          hint="Сколько кусков максимум вернуть. Для файла на 100к слов (это ~600 кусков) обычно хватает 5–10."
        />

        <SliderRow
          label="Минимальный вес куска"
          display={minScore.toFixed(2)}
          tooltip="Кусок вставляется, только если его вес не ниже этого порога"
          min={0}
          max={1}
          step={0.01}
          value={minScore}
          onChange={setMinScore}
          onCommit={(v) => {
            if (config && v !== config.retrieval.minScore) void patch({ retrieval: { minScore: v } });
          }}
          hint="Кусок вставляется, только если его вес не ниже порога. 0.3 — разумный старт; смотри на «максимальный вес» выше и подстраивай."
        />

        <div className="row between" style={{ marginTop: 4 }}>
          <div style={{ paddingRight: 16 }}>
            <div className="small" style={{ fontWeight: 600 }} title={t("Отбрасывает куски, заметно слабее лучшего результата")}>
              {t("Умная отсечка")}
            </div>
            <div className="hint">
              {t("Если лучший кусок явно сильнее остальных, слабые отбрасываются автоматически.")}
            </div>
          </div>
          <button
            className={`switch ${smartOn ? "on" : ""}`}
            title={t("Включить/выключить умную отсечку относительно лучшего результата")}
            aria-label={t("Переключить умную отсечку")}
            aria-pressed={smartOn}
            onClick={() => {
              const next = !smartOn;
              setSmartOn(next);
              void patch({ retrieval: { smartCutoff: { enabled: next } } });
            }}
          />
        </div>

        {smartOn && (
          <div style={{ marginTop: 14 }}>
            <SliderRow
              label="Не ниже доли от лучшего"
              display={`${Math.round(ratio * 100)}%`}
              tooltip="Куски слабее этой доли от лучшего результата не вставляются"
              min={0}
              max={1}
              step={0.05}
              value={ratio}
              onChange={setRatio}
              onCommit={(v) => {
                if (config && v !== config.retrieval.smartCutoff.relativeRatio) {
                  void patch({ retrieval: { smartCutoff: { relativeRatio: v } } });
                }
              }}
              hint="Куски слабее этой доли от лучшего результата не вставляются. 70% — мягко, 90% — жёстко."
            />
            <SliderRow
              label="Не дальше отрыва от лучшего"
              display={`−${gap.toFixed(2)}`}
              tooltip="Куски, отставшие от лучшего больше чем на эту величину, не вставляются"
              min={0}
              max={1}
              step={0.01}
              value={gap}
              onChange={setGap}
              onCommit={(v) => {
                if (config && v !== config.retrieval.smartCutoff.absoluteGap) {
                  void patch({ retrieval: { smartCutoff: { absoluteGap: v } } });
                }
              }}
              hint="И куски, отставшие от лучшего больше чем на эту величину веса."
            />
          </div>
        )}
      </div>

      {/* --- Гибридный поиск: смысл + точные слова --- */}
      <div className="card">
        <div className="row between" style={{ marginBottom: 8 }}>
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            {t("Гибридный поиск")}
          </h3>
          <RestartOpencodeButton show={changed("hybrid", config?.retrieval.hybrid)} onRestart={restartOpencode} />
        </div>
        <p className="small muted" style={{ marginTop: 0 }}>
          {t("Обычный поиск идёт «по смыслу»: он понимает перефраз, но может промахнуться мимо точного имени или редкого слова. Гибрид дополнительно ищет по точным словам (BM25) и смешивает результаты. Выбери, что важнее: скорость или качество.")}
        </p>

        {(
          [
            ["off", "Выключен · только смысл", "Быстрее всего: только векторы."],
            ["a", "A · Быстро", "Переранжировать уже найденные куски по точным словам. Ничего не меняет в базе."],
            ["b", "B · Качественнее", "Плюс полнотекстовый поиск по всей коллекции. Один раз создаст текстовый индекс в Qdrant."],
          ] as const
        ).map(([id, label, desc]) => (
          <label key={id} className="check-row" title={t(desc)}>
            <input
              type="radio"
              name="hybrid-mode"
              checked={hybridMode === id}
              onChange={() => {
                setHybridMode(id);
                void patch({ retrieval: { hybrid: { mode: id } } });
              }}
            />
            <span>{t(label)}</span>
            <span className="muted small">{t(desc)}</span>
          </label>
        ))}

        {hybridMode !== "off" && (
          <div style={{ marginTop: 10 }}>
            <SliderRow
              label="Баланс: смысл ↔ слова"
              display={`${Math.round(hybridWeight * 100)}% ${t("смысла")}`}
              tooltip="Доля смыслового поиска в итоговом весе; остальное — точные слова"
              min={0}
              max={1}
              step={0.05}
              value={hybridWeight}
              onChange={setHybridWeight}
              onCommit={(v) => {
                if (config && v !== config.retrieval.hybrid.weight) {
                  void patch({ retrieval: { hybrid: { weight: v } } });
                }
              }}
              hint="100% — решают только векторы, 0% — только точные слова. 60% — разумный старт."
            />
          </div>
        )}

        <div className="hint" style={{ marginTop: 6 }}>
          {t("Как проверить, что работает:")}
        </div>
        <ol className="muted small" style={{ margin: 0, paddingLeft: 20, lineHeight: 1.8 }}>
          <li>
            {t("Точное имя или редкий термин: введи его одним словом и сравни «Выключен» и «B» — гибрид должен поднять куски с этим словом.")}
          </li>
          <li>
            {t("Перефраз: спроси своими словами, не используя слов из документов. Тут обычно выигрывает чистый смысл.")}
          </li>
          <li>{t("Числа и аббревиатуры (даты, артикулы, сокращения) — родная стихия поиска по словам.")}</li>
        </ol>
      </div>

      {/* --- Раскрытая плитка целиком (модалка) --- */}
      {opened && (
        <div className="modal-backdrop" onClick={() => setOpenIndex(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">{opened.relPath}</div>
            <div className="modal-body" style={{ padding: 16 }}>
              <div className="row" style={{ marginBottom: 10 }}>
                <span className="score-num" style={{ minWidth: 0, textAlign: "left" }}>
                  {opened.score.toFixed(3)}
                </span>
                <span className="result-path">
                  {t("кусок")} {opened.chunkIndex} · {opened.source}
                </span>
              </div>
              <div className="result-text" style={{ maxHeight: "55vh" }}>
                {opened.text}
              </div>
            </div>
            <div className="modal-foot">
              <span className="crumb">
                {opened.indexedAt ? `${t("проиндексировано:")} ${opened.indexedAt}` : ""}
              </span>
              <button className="btn small" title={t("Закрыть")} onClick={() => setOpenIndex(null)}>
                {t("Закрыть")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
