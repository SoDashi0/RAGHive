// =============================================================================
// components/ImportModal.tsx - the chunk import dialog (the ⤒ button).
//
// Steps:
//   1. Pick JSON files: several via the browser AND/OR paths on disk.
//   2. "Check files" -> summary: chunks, vectors, model, dimension.
//   3. If the file's vector model differs from the connected one - choose:
//      recompute / upload as-is (search may be wrong) / cancel.
//   4. Where: a new collection (with a name) or several existing ones
//      (existing ones are available only when models match).
//   5. How: add/update or replace everything; update the manifest or not.
//   6. "Start" -> result: points, files, errors.
// =============================================================================

"use client";

import { t } from "@/lib/i18n";

import { useEffect, useRef, useState } from "react";
import { CollectionsResponse, fetchJson } from "./lib-client";

/** Summary of one file (analyze response). */
interface Summary {
  name: string;
  ok: boolean;
  error?: string;
  collection?: string;
  chunks: number;
  hasVectors: boolean;
  dim?: number;
  model?: string;
}

interface AnalyzeResponse {
  files: Summary[];
  currentEmbedding: { provider: string; model: string };
}

export function ImportModal({
  onClose,
  onStarted,
}: {
  onClose: () => void;
  /** The import runs in the background: the window can be closed, progress is bottom-right. */
  onStarted: () => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);

  // --- Selected inputs ---
  const [files, setFiles] = useState<File[]>([]);
  const [paths, setPaths] = useState<string[]>([]);
  const [pathInput, setPathInput] = useState("");

  // --- File check ---
  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [policy, setPolicy] = useState<"revectorize" | "as-is" | null>(null);

  // --- Target and mode ---
  const [collections, setCollections] = useState<CollectionsResponse["collections"] | null>(null);
  const [targetMode, setTargetMode] = useState<"new" | "existing">("new");
  const [newName, setNewName] = useState("");
  const [targets, setTargets] = useState<string[]>([]);
  const [writeMode, setWriteMode] = useState<"merge" | "replace">("merge");
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [updateManifest, setUpdateManifest] = useState(true);

  // --- Run ---
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The collection list is needed to pick an existing target.
  useEffect(() => {
    void fetchJson<CollectionsResponse>("/api/collections")
      .then((r) => setCollections(r.collections))
      .catch(() => setCollections([]));
  }, []);

  // Files whose vectors come from another model (or an unknown one).
  const mismatchFiles = analysis
    ? analysis.files.filter(
        (f) =>
          f.ok &&
          f.hasVectors &&
          f.model !== `${analysis.currentEmbedding.provider}/${analysis.currentEmbedding.model}`,
      )
    : [];
  const hasMismatch = mismatchFiles.length > 0;
  const policyResolved = !hasMismatch || policy !== null;
  // Existing collections are offered only if the vectors will be from the current model.
  const existingAllowed = !hasMismatch || policy === "revectorize";
  const effectiveTarget = existingAllowed ? targetMode : "new";

  /** Build the multipart request body. */
  function buildForm(action: string): FormData {
    const form = new FormData();
    form.set("action", action);
    for (const file of files) form.append("files", file, file.name);
    for (const p of paths) form.append("paths", p);
    form.set(
      "options",
      JSON.stringify({
        target:
          effectiveTarget === "new"
            ? { mode: "new", name: newName }
            : { mode: "existing", collections: targets },
        writeMode,
        updateManifest,
        vectorPolicy: policy ?? "as-is",
      }),
    );
    return form;
  }

  async function postForm(action: string): Promise<any> {
    const res = await fetch("/api/import", { method: "POST", body: buildForm(action) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
    return data;
  }

  /** Step 1: check the selection and show a summary. */
  async function analyze() {
    if (!files.length && !paths.length) {
      setError(t("Выбери хотя бы один JSON-файл."));
      return;
    }
    setAnalyzing(true);
    setError(null);
    setAnalysis(null);
    setPolicy(null);
    try {
      setAnalysis(await postForm("analyze"));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAnalyzing(false);
    }
  }

  /** Step 2: start the import in the background. */
  async function run() {
    if (effectiveTarget === "new" && !newName.trim()) {
      setError(t("Впиши имя новой коллекции."));
      return;
    }
    if (effectiveTarget === "existing" && !targets.length) {
      setError(t("Отметь хотя бы одну существующую коллекцию."));
      return;
    }
    if (writeMode === "replace" && !confirmReplace) {
      setError(t("Подтверди замену: данные в целевых коллекциях будут стёрты."));
      return;
    }
    setRunning(true);
    setError(null);
    try {
      await postForm("run");
      // The work went to the background: close this window, the small one tracks it.
      onStarted();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRunning(false);
    }
  }

  const modelLabel = analysis
    ? `${analysis.currentEmbedding.provider}/${analysis.currentEmbedding.model}`
    : "…";

  return (
    <div className="modal-backdrop" onClick={() => !running && onClose()}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span>{t("Импорт чанков из JSON")}</span>
          <button
            className="modal-close"
            title={t("Закрыть")}
            aria-label={t("Закрыть окно импорта")}
            disabled={running}
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className="modal-body" style={{ padding: 16 }}>
          {/* --- Step 0: what to import --- */}
          <h3 className="card-title">{t("Файлы")}</h3>
          <input
            ref={fileInput}
            type="file"
            accept=".json,application/json"
            multiple
            style={{ display: "none" }}
            onChange={(e) => {
              setFiles(Array.from(e.target.files ?? []));
              setAnalysis(null);
              setPolicy(null);
            }}
          />
          <div className="row" style={{ marginBottom: 8, flexWrap: "wrap" }}>
            <button
              className="btn small"
              title={t("Открыть выбор JSON-файлов (можно несколько)")}
              onClick={() => fileInput.current?.click()}
            >
              {t("Выбрать JSON-файлы…")}
            </button>
            <span className="hint" style={{ margin: 0 }}>
              {t("можно несколько сразу")}
            </span>
          </div>

          {files.map((f) => (
            <div key={f.name + f.size} className="row between small mono" style={{ padding: "2px 0" }}>
              <span style={{ wordBreak: "break-all" }}>{f.name}</span>
              <button
                className="btn small"
                title={t("Убрать файл")}
                onClick={() => {
                  setFiles(files.filter((x) => x !== f));
                  setAnalysis(null);
                }}
              >
                ×
              </button>
            </div>
          ))}

          <div className="row" style={{ marginTop: 8 }}>
            <input
              className="input mono"
              title={t("Полный путь к JSON-файлу на диске")}
              placeholder={t("или путь на диске: D:\\backup\\lora_exp_1.json")}
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                const p = pathInput.trim();
                if (p && !paths.includes(p)) setPaths([...paths, p]);
                setPathInput("");
                setAnalysis(null);
              }}
            />
            <button
              className="btn small"
              title={t("Добавить этот путь к списку файлов импорта")}
              onClick={() => {
                const p = pathInput.trim();
                if (!p) return;
                if (!paths.includes(p)) setPaths([...paths, p]);
                setPathInput("");
                setAnalysis(null);
              }}
            >
              {t("Добавить")}
            </button>
          </div>
          {paths.map((p) => (
            <div key={p} className="row between small mono" style={{ padding: "2px 0" }}>
              <span style={{ wordBreak: "break-all" }}>{p}</span>
              <button
                className="btn small"
                title={t("Убрать путь")}
                onClick={() => {
                  setPaths(paths.filter((x) => x !== p));
                  setAnalysis(null);
                }}
              >
                ×
              </button>
            </div>
          ))}

          <div className="row" style={{ marginTop: 10 }}>
            <button
              className="btn"
              title={t("Разобрать выбранные файлы: формат, куски, векторы, модель")}
              onClick={() => void analyze()}
              disabled={analyzing}
            >
              {analyzing ? <span className="spinner" /> : t("Проверить файлы")}
            </button>
          </div>

          {/* --- File summary --- */}
          {analysis && (
            <div style={{ marginTop: 12 }}>
              {analysis.files.map((f) => (
                <div key={f.name} className="small" style={{ marginBottom: 6 }}>
                  <span className="mono" style={{ wordBreak: "break-all" }}>{f.name}</span>{" "}
                  {f.ok ? (
                    <span className="muted">
                      · {f.chunks} кусков · векторы: {f.hasVectors ? `да (dim ${f.dim})` : t("нет")} ·
                      модель: {f.model ?? t("неизвестна")}
                      {f.collection ? t(" · из «{name}»", { name: f.collection }) : ""}
                    </span>
                  ) : (
                    <span style={{ color: "var(--err)" }}>{t("· ошибка:")} {f.error}</span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* --- Model mismatch warning --- */}
          {hasMismatch && policy === null && (
            <div
              className="card"
              style={{ borderColor: "rgba(251,191,36,.45)", marginTop: 12, marginBottom: 0 }}
            >
              <h3 className="card-title" style={{ color: "var(--warn)", marginBottom: 6 }}>
                {t("Модель векторов не совпадает")}
              </h3>
              <p className="small muted" style={{ marginTop: 0 }}>
                {t("Подключённая модель:")} <b>{modelLabel}</b>. В файле:{" "}
                <b>{mismatchFiles.map((f) => f.model ?? t("неизвестна")).join(", ")}</b>{t(". Векторы разных моделей несравнимы — поиск по ним будет врать.")}
              </p>
              <div className="row" style={{ flexWrap: "wrap" }}>
                <button
                  className="btn primary small"
                  title={t("Пересчитать векторы текущим эмбеддером")}
                  onClick={() => setPolicy("revectorize")}
                >
                  {t("Перевекторизовать")}
                </button>
                <button
                  className="btn small"
                  title={t("Залить векторы из файла как есть (поиск может врать)")}
                  onClick={() => setPolicy("as-is")}
                >
                  {t("Загрузить как есть")}
                </button>
                <button className="btn small" title={t("Не импортировать")} onClick={onClose}>
                  {t("Отмена")}
                </button>
              </div>
            </div>
          )}

          {/* --- Target, mode, manifest --- */}
          {analysis && policyResolved && (
            <>
              <h3 className="card-title" style={{ marginTop: 16 }}>
                {t("Куда импортировать")}
              </h3>
              <label className="check-row">
                <input
                  type="radio"
                  name="import-target"
                  title={t("Создать новую коллекцию с заданным именем")}
                  checked={effectiveTarget === "new"}
                  onChange={() => setTargetMode("new")}
                />
                <span>{t("Новая коллекция")}</span>
              </label>
              {effectiveTarget === "new" && (
                <div style={{ paddingLeft: 24, marginBottom: 6 }}>
                  <input
                    className="input mono"
                    title={t("Имя новой коллекции в Qdrant")}
                    placeholder={t("имя новой коллекции, например lora_import")}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                  />
                </div>
              )}
              <label className="check-row">
                <input
                  type="radio"
                  name="import-target"
                  title={t("Залить в уже существующие коллекции (можно несколько)")}
                  checked={effectiveTarget === "existing"}
                  disabled={!existingAllowed}
                  onChange={() => setTargetMode("existing")}
                />
                <span style={{ opacity: existingAllowed ? 1 : 0.5 }}>
                  {t("Существующая коллекция (можно несколько)")}
                </span>
              </label>
              {!existingAllowed && (
                <p className="hint" style={{ marginTop: 0 }}>
                  {t("Недоступно: векторы в файле от другой модели. Перевекторизуй, чтобы класть в существующую коллекцию.")}
                </p>
              )}
              {effectiveTarget === "existing" && (
                <div style={{ paddingLeft: 24, marginBottom: 6 }}>
                  {collections === null ? (
                    <span className="hint">{t("Загружаю коллекции…")}</span>
                  ) : collections.length === 0 ? (
                    <span className="hint">{t("Коллекций нет.")}</span>
                  ) : (
                    collections.map((c) => (
                      <label key={c.name} className="check-row">
                        <input
                          type="checkbox"
                          title={t("Куда залить данные (можно несколько коллекций)")}
                          checked={targets.includes(c.name)}
                          onChange={() =>
                            setTargets((prev) =>
                              prev.includes(c.name)
                                ? prev.filter((n) => n !== c.name)
                                : [...prev, c.name],
                            )
                          }
                        />
                        <span className="mono">{c.name}</span>
                        <span className="muted small">
                          {c.pointsCount} {t("точек")}{c.dim ? ` · dim ${c.dim}` : ""}
                        </span>
                      </label>
                    ))
                  )}
                </div>
              )}

              <h3 className="card-title" style={{ marginTop: 16 }}>
                {t("Как записывать")}
              </h3>
              <label className="check-row">
                <input
                  type="radio"
                  name="import-write"
                  title={t("Существующие id перезапишутся, новые добавятся")}
                  checked={writeMode === "merge"}
                  onChange={() => setWriteMode("merge")}
                />
                <span>{t("Добавить/обновить")}</span>
                <span className="muted small">{t("совпавшие id перезапишутся, остальные добавятся")}</span>
              </label>
              <label className="check-row">
                <input
                  type="radio"
                  name="import-write"
                  title={t("Сначала стереть всё содержимое целевых коллекций")}
                  checked={writeMode === "replace"}
                  onChange={() => setWriteMode("replace")}
                />
                <span>{t("Заменить всё")}</span>
                <span className="muted small">{t("сначала стереть выбранные коллекции")}</span>
              </label>
              {writeMode === "replace" && (
                <label className="check-row" style={{ color: "var(--warn)" }}>
                  <input
                    type="checkbox"
                    title={t("Подтверждение: данные в целевых коллекциях будут стёрты")}
                    checked={confirmReplace}
                    onChange={(e) => setConfirmReplace(e.target.checked)}
                  />
                  <span>{t("Да, стереть данные в целевых коллекциях")}</span>
                </label>
              )}

              <label className="check-row" style={{ marginTop: 6 }}>
                <input
                  type="checkbox"
                  title={t("Чтобы индексация знала, что импортированные файлы уже залиты")}
                  checked={updateManifest}
                  onChange={(e) => setUpdateManifest(e.target.checked)}
                />
                <span>{t("Обновить манифест")}</span>
                <span className="muted small">
                  {t("индексация будет знать, что эти файлы уже залиты")}
                </span>
              </label>

              <div className="row" style={{ marginTop: 14 }}>
                <button
                  className="btn primary"
                  title={t("Запустить импорт в фоне: окно можно будет закрыть")}
                  onClick={() => void run()}
                  disabled={running}
                >
                  {running ? <span className="spinner" /> : t("Начать")}
                </button>
                {running && <span className="small muted">{t("Запускаю…")}</span>}
              </div>
            </>
          )}

          {error && (
            <p className="small" style={{ color: "var(--err)", marginBottom: 0 }}>
              {error}
            </p>
          )}
        </div>
        <div className="modal-foot">
          <span className="crumb">{t("Формат: raghive-chunks v1 или старый chunks.json")}</span>
          <button className="btn small" title={t("Закрыть окно (импорт продолжится в фоне)")} onClick={onClose} disabled={running}>
            {t("Закрыть")}
          </button>
        </div>
      </div>
    </div>
  );
}
