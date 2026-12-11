// =============================================================================
// components/tabs/EmbeddingsTab.tsx - the Embedder tab: how vectors are computed.
//
// Three options in the dropdown:
//   * Local server - Ollama (native /api/embed) OR any OpenAI-compatible
//     server: vLLM, LM Studio, llama.cpp (/v1/embeddings).
//     The console understands both protocols;
//   * Cloud API - any OpenAI-compatible service: OpenAI, Voyage, Jina...
//     (Base URL + model + key; the key is stored in data/config.json and hidden);
//   * Test - pipeline check without network (meaningless vectors!).
//
// "Saved connections": keep a "url + model" preset under different names
// (even with the same url) and switch with one click.
// The API key is not stored in connections - it is shared for the cloud provider.
//
// The model list is loaded from the server itself (the "Models" button):
// Ollama /api/tags, otherwise /v1/models; for the cloud /v1/models with the key.
// =============================================================================

"use client";

import { t } from "@/lib/i18n";

import { useEffect, useRef, useState } from "react";
import { ConfigResponse, ModelsResponse, fetchJson } from "../lib-client";
import { GoToIndexingButton } from "../RestartOpencodeHint";

interface TestResult {
  ok: boolean;
  message?: string;
  dim?: number;
  latencyMs?: number;
  error?: string;
}

type ProviderId = ConfigResponse["embedding"]["provider"];
type SavedConnection = ConfigResponse["embedding"]["savedConnections"][number];

/** Short server-type label (the server-side lib/config is not pulled into the client). */
function providerLabel(id: ProviderId): string {
  switch (id) {
    case "ollama":
      return t("Локальный сервер");
    case "openai":
      return t("Облачный API");
    case "mock":
      return t("Тестовый");
  }
}

export function EmbeddingsTab({
  config,
  reload,
  onGo,
}: {
  config: ConfigResponse | null;
  reload: () => void;
  /** Jump to another tab (e.g. Indexing). */
  onGo: (tab: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState("");
  // Models loaded from the server (for the dropdown).
  const [models, setModels] = useState<string[] | null>(null);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  // Label of the connection being saved.
  const [connectionName, setConnectionName] = useState("");

  // Snapshot of the block settings taken on open: if the user reverts
  // everything, the button disappears (nothing to reindex).
  const baseline = useRef<Record<string, string> | null>(null);
  useEffect(() => {
    if (!config || baseline.current) return;
    baseline.current = {
      provider: JSON.stringify(config.embedding.provider),
      local: JSON.stringify([config.embedding.ollama.baseUrl, config.embedding.ollama.model]),
      api: JSON.stringify([config.embedding.openai.baseUrl, config.embedding.openai.model]),
    };
  }, [config]);
  /** Do the block settings differ from the original ones? */
  function changed(block: string, value: unknown): boolean {
    if (!baseline.current) return false;
    return JSON.stringify(value) !== baseline.current[block];
  }

  // Narrow the type once: below, cfg is guaranteed not to be null.
  if (!config) return <div className="empty">{t("Загрузка…")}</div>;
  const cfg: ConfigResponse = config;

  const provider = cfg.embedding.provider;
  const currentModel =
    provider === "ollama"
      ? cfg.embedding.ollama.model
      : provider === "openai"
        ? cfg.embedding.openai.model
        : "mock-hash";
  const currentBaseUrl =
    provider === "ollama"
      ? cfg.embedding.ollama.baseUrl
      : provider === "openai"
        ? cfg.embedding.openai.baseUrl
        : "";

  /** Save a config fragment and reload. */
  async function save(patch: Record<string, unknown>) {
    setError(null);
    try {
      await fetchJson("/api/config", { method: "PUT", body: JSON.stringify(patch) });
      reload();

    } catch (err) {
      setError((err as Error).message);
    }
  }


  /** Switch the provider in the dropdown. */
  async function switchProvider(id: ProviderId) {
    setModels(null);
    setModelsError(null);
    await save({ embedding: { provider: id } });
  }

  /** Fetch the model list from the current server. */
  async function loadModels() {
    setLoadingModels(true);
    setModels(null);
    setModelsError(null);
    try {
      const res = await fetchJson<ModelsResponse>("/api/embeddings/models", {
        method: "POST",
        body: JSON.stringify({
          provider,
          baseUrl: currentBaseUrl,
          apiKey: apiKeyInput || undefined,
        }),
      });
      setModels(res.models);
      if (res.error) setModelsError(res.error);
    } catch (err) {
      setModelsError((err as Error).message);
    } finally {
      setLoadingModels(false);
    }
  }

  /** Save the current connection to the list. */
  async function saveConnection() {
    if (provider === "mock") {
      setError(t("Тестовому провайдеру подключение не нужно."));
      return;
    }
    // No duplicates: same type + url + model.
    const exists = cfg.embedding.savedConnections.some(
      (c) => c.provider === provider && c.baseUrl === currentBaseUrl && c.model === currentModel,
    );
    if (exists) {
      setError(t("Такое подключение уже сохранено."));
      return;
    }
    const name = connectionName.trim() || `${providerLabel(provider)} · ${currentModel}`;
    await save({
      embedding: {
        savedConnections: [
          ...cfg.embedding.savedConnections,
          {
            id: "conn_" + Math.random().toString(36).slice(2, 10),
            name,
            provider,
            baseUrl: currentBaseUrl,
            model: currentModel,
          },
        ],
      },
    });
    setConnectionName("");
  }

  /** Apply a saved connection (URL + model + type). */
  async function applyConnection(conn: SavedConnection) {
    const patch =
      conn.provider === "ollama"
        ? { embedding: { provider: "ollama", ollama: { baseUrl: conn.baseUrl, model: conn.model } } }
        : { embedding: { provider: "openai", openai: { baseUrl: conn.baseUrl, model: conn.model } } };
    await save(patch);
  }

  /** Remove a connection from the list. */
  async function removeConnection(conn: SavedConnection) {
    await save({
      embedding: {
        savedConnections: cfg.embedding.savedConnections.filter((c) => c.id !== conn.id),
      },
    });
  }

  /**
   * Save the current provider settings.
   * The key is sent ONLY when typed into the field - otherwise the server keeps the old one.
   */
  async function saveSettings() {
    setSaving(true);
    setError(null);
    try {
      await fetchJson("/api/config", {
        method: "PUT",
        body: JSON.stringify({
          embedding: {
            provider,
            ollama: cfg.embedding.ollama,
            openai: { ...cfg.embedding.openai, apiKey: "" },
            mock: cfg.embedding.mock,
          },
          ...(apiKeyInput ? { apiKeyUpdate: apiKeyInput } : {}),
        }),
      });
      setApiKeyInput("");
      reload();

    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  /** Probe: one short text -> dim and latency. */
  async function runTest() {
    setTesting(true);
    setTest(null);
    try {
      const result = await fetchJson<TestResult>("/api/embeddings/test", {
        method: "POST",
        body: JSON.stringify({
          provider,
          baseUrl:
            provider === "ollama"
              ? cfg.embedding.ollama.baseUrl
              : cfg.embedding.openai.baseUrl,
          model:
            provider === "ollama"
              ? cfg.embedding.ollama.model
              : provider === "openai"
                ? cfg.embedding.openai.model
                : undefined,
          apiKey: apiKeyInput || undefined,
          dim: provider === "mock" ? cfg.embedding.mock.dim : undefined,
        }),
      });
      setTest(result);
    } catch (err) {
      setTest({ ok: false, error: (err as Error).message });
    } finally {
      setTesting(false);
    }
  }

  /** Save the current provider's model. */
  async function saveModel(model: string) {
    if (provider === "ollama") await save({ embedding: { ollama: { model } } });
    else await save({ embedding: { openai: { model } } });
  }

  /**
   * Model field: a plain input until the list is loaded; after "Models" it
   * becomes a real dropdown, and a choice is saved immediately. "✎" returns
   * to manual input.
   */
  function modelControl(current: string) {
    if (models && models.length > 0) {
      return (
        <div className="row">
          <select
            className="input"
            title={t("Список моделей сервера: выбери нужную (или введи вручную через ✎)")}
            value={current}
            onChange={(e) => void saveModel(e.target.value)}
          >
            {!models.includes(current) && <option value={current}>{current}</option>}
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <button
            className="btn small"
            title={t("Ввести модель вручную")}
            aria-label={t("Ввести модель вручную")}
            onClick={() => setModels(null)}
          >
            ✎
          </button>
        </div>
      );
    }
    return (
      <input
        key={`model-input-${provider}-${current}`}
        className="input mono"
        title={t("Имя модели эмбеддингов, например qwen3-embedding:4b или text-embedding-3-small")}
        defaultValue={current}
        onBlur={(e) => {
          const value = e.target.value.trim();
          if (value && value !== current) void saveModel(value);
        }}
      />
    );
  }

  /** The "Models" button plus the result label (shared by local and API). */
  const modelsRow = (
    <div className="row" style={{ marginTop: 6 }}>
      <button
        className="btn small"
        title={t("Запросить у сервера список доступных моделей")}
        onClick={() => void loadModels()}
        disabled={loadingModels}
      >
        {loadingModels ? <span className="spinner" /> : t("Модели")}
      </button>
      {models && (
        <span className="hint" style={{ margin: 0 }}>
          {models.length ? t("доступно моделей: {n}", { n: models.length }) : t("список пуст")}
        </span>
      )}
      {modelsError && (
        <span className="small" style={{ color: "var(--err)" }}>
          {modelsError}
        </span>
      )}
    </div>
  );

  return (
    <div>
      {/* --- Provider: dropdown --- */}
      <div className="card">
        <div className="row between" style={{ marginBottom: 8 }}>
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            {t("Провайдер эмбеддингов")}
          </h3>
          <GoToIndexingButton show={changed("provider", cfg.embedding.provider)} onGo={() => onGo("indexing")} />
        </div>
        <div className="field" style={{ maxWidth: 420 }}>
          <select
            className="input"
            title={t("Локальный сервер понимает и Ollama, и vLLM/LM Studio; облачный API — любой OpenAI-совместимый")}
            value={provider}
            onChange={(e) => void switchProvider(e.target.value as ProviderId)}
          >
            <option value="ollama">{t("Локальный сервер · Ollama / vLLM / LM Studio")}</option>
            <option value="openai">{t("Облачный API · OpenAI-совместимый")}</option>
            <option value="mock">{t("Тестовый · без сети")}</option>
          </select>
        </div>
        <p className="hint" style={{ marginBottom: 0 }}>
          {t("Сменишь модель эмбеддингов — размерность векторов изменится, и коллекцию придётся пересоздать (кнопка в «Настройках»). Векторы разных моделей несравнимы между собой.")}
        </p>
      </div>

      {/* --- Local server --- */}
      {provider === "ollama" && (
        <div className="card">
          <div className="row between" style={{ marginBottom: 8 }}>
            <h3 className="card-title" style={{ marginBottom: 0 }}>
              {t("Настройки локального сервера")}
            </h3>
            <GoToIndexingButton show={changed("local", [cfg.embedding.ollama.baseUrl, cfg.embedding.ollama.model])} onGo={() => onGo("indexing")} />
          </div>
          <div className="grid-2">
            <div className="field">
              <label>Base URL</label>
              <input
                key={`local-url-${cfg.embedding.ollama.baseUrl}`}
                className="input mono"
                title={t("Адрес локального сервера: у Ollama обычно 11434, у vLLM/LM Studio свой порт с путём /v1")}
                defaultValue={cfg.embedding.ollama.baseUrl}
                onBlur={(e) => void save({ embedding: { ollama: { baseUrl: e.target.value.trim() } } }) }
              />
              <div className="hint">Ollama: http://localhost:11434 · vLLM: http://localhost:8000/v1</div>
            </div>
            <div className="field">
              <label>{t("Модель")}</label>
              {modelControl(cfg.embedding.ollama.model)}
              <div className="hint">{t("Например: qwen3-embedding:4b. Можно не вводить руками:")}</div>
              {modelsRow}
            </div>
          </div>
        </div>
      )}

      {/* --- Cloud API --- */}
      {provider === "openai" && (
        <div className="card">
          <div className="row between" style={{ marginBottom: 8 }}>
            <h3 className="card-title" style={{ marginBottom: 0 }}>
              {t("Настройки облачного API")}
            </h3>
            <GoToIndexingButton show={changed("api", [cfg.embedding.openai.baseUrl, cfg.embedding.openai.model])} onGo={() => onGo("indexing")} />
          </div>
          <div className="grid-2">
            <div className="field">
              <label>{t("Base URL (OpenAI-совместимый)")}</label>
              <input
                key={`api-url-${cfg.embedding.openai.baseUrl}`}
                className="input mono"
                title={t("Корень OpenAI-совместимого API, обычно оканчивается на /v1")}
                defaultValue={cfg.embedding.openai.baseUrl}
                onBlur={(e) => void save({ embedding: { openai: { baseUrl: e.target.value.trim() } } }) }
              />
              <div className="hint">
                OpenAI: https://api.openai.com/v1 · Voyage: https://api.voyageai.com/v1 · Jina:
                https://api.jina.ai/v1
              </div>
            </div>
            <div className="field">
              <label>{t("Модель")}</label>
              {modelControl(cfg.embedding.openai.model)}
              <div className="hint">{t("Например: text-embedding-3-small, voyage-code-3")}</div>
              {modelsRow}
            </div>
          </div>
          <div className="field">
            <label>
              {t("API-ключ")} {cfg.apiKeySet && <span style={{ color: "var(--ok)" }}>{t("· ключ сохранён")}</span>}
            </label>
            <input
              className="input mono"
              title={t("Уходит в заголовке Authorization: Bearer; хранится только на этом компьютере")}
              type="password"
              placeholder={cfg.apiKeySet ? t("•••••••••••• (оставь пустым, чтобы не менять)") : "sk-..."}
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
            />
            <div className="hint">
              {t("Ключ хранится в data/config.json на твоей машине (в UI никогда не показывается целиком).")}
            </div>
          </div>
        </div>
      )}

      {/* --- Test provider --- */}
      {provider === "mock" && (
        <div className="card">
          <h3 className="card-title">{t("Тестовый провайдер")}</h3>
          <div className="field" style={{ maxWidth: 240 }}>
            <label>{t("Размерность вектора (dim)")}</label>
            <input className="input mono" title={t("Размерность тестовых векторов (для проверки пайплайна)")} type="number" value={cfg.embedding.mock.dim} disabled />
          </div>
          <p className="hint" style={{ marginBottom: 0 }}>
            {t("Векторы считаются из sha256 текста: детерминированные, но БЕЗ смыслового поиска. Годится только чтобы проверить пайплайн (чанкование, Qdrant, поиск) без сервера и без ключа.")}
          </p>
        </div>
      )}

      {/* --- Saved connections --- */}
      <div className="card">
        <h3 className="card-title">
          {t("Сохранённые подключения ({n})", { n: cfg.embedding.savedConnections.length })}
        </h3>
        <p className="small muted" style={{ marginTop: 0 }}>
          {t("Наборы «сервер + модель» под своими подписями: даже с одним URL можно держать разные модели. Ключ API тут не хранится — он один общий у облачного провайдера.")}
        </p>
        <div className="row" style={{ marginBottom: 10 }}>
          <input
            className="input"
            title={t("Подпись, чтобы отличать подключения с одинаковым URL")}
            placeholder={t("подпись (необязательно), например «Лора · qwen3-embedding»")}
            value={connectionName}
            onChange={(e) => setConnectionName(e.target.value)}
          />
          <button
            className="btn small"
            title={t("Добавить текущий сервер и модель в список подключений")}
            onClick={() => void saveConnection()}
            disabled={provider === "mock"}
          >
            {t("Сохранить текущее")}
          </button>
        </div>
        {cfg.embedding.savedConnections.length === 0 ? (
          <div className="empty">{t("Пока ничего не сохранено.")}</div>
        ) : (
          cfg.embedding.savedConnections.map((conn) => (
            <div className="source-item" key={conn.id} style={{ padding: "8px 10px", marginBottom: 6 }}>
              <div style={{ flex: 1 }}>
                <div className="small" style={{ fontWeight: 600 }}>
                  {conn.name}
                </div>
                <div className="mono small muted" style={{ wordBreak: "break-all" }}>
                  {providerLabel(conn.provider)} · {conn.baseUrl} · {conn.model}
                </div>
              </div>
              <button
                className="btn small"
                title={t("Сделать это подключение активным (тип, URL и модель)")}
                onClick={() => void applyConnection(conn)}
              >
                {t("Применить")}
              </button>
              <button
                className="btn danger small"
                title={t("Удалить подключение")}
                onClick={() => void removeConnection(conn)}
              >
                ×
              </button>
            </div>
          ))
        )}
      </div>

      {/* --- Test and save --- */}
      <div className="card">
        <div className="row between">
          <div>
            <h3 className="card-title" style={{ marginBottom: 0 }}>
              {t("Проверка и сохранение")}
            </h3>
            <p className="hint" style={{ marginBottom: 0 }}>
              {t("«Проверить» шлёт один пробный текст и показывает размерность — можно тестировать до сохранения.")}
            </p>
          </div>
          <div className="row">
            <button
              className="btn small"
              title={t("Один пробный текст: проверяем, что сервер отвечает, и узнаём размерность")}
              onClick={() => void runTest()}
              disabled={testing}
            >
              {testing ? <span className="spinner" /> : t("Проверить")}
            </button>
            <button
              className="btn primary small"
              title={t("Записать настройки эмбеддера в конфиг")}
              onClick={() => void saveSettings()}
              disabled={saving}
            >
              {t("Сохранить")}
            </button>
          </div>
        </div>
        {test && (
          <p
            className="small mono"
            style={{ marginBottom: 0, marginTop: 12, color: test.ok ? "var(--ok)" : "var(--err)" }}
          >
            {test.ok ? test.message : test.error}
          </p>
        )}
        {error && (
          <p className="small" style={{ color: "var(--err)", marginBottom: 0 }}>
            {error}
          </p>
        )}
      </div>

    </div>
  );
}
