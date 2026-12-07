// =============================================================================
// components/tabs/EmbeddingsTab.tsx — «Эмбеддер»: чем считать векторы.
//
// Три варианта в выпадающем списке:
//   * Локальный сервер — Ollama (нативный /api/embed) ИЛИ любой
//     OpenAI-совместимый сервер: vLLM, LM Studio, llama.cpp (/v1/embeddings).
//     Консоль сама понимает оба протокола;
//   * Облачный API — любой OpenAI-совместимый сервис: OpenAI, Voyage, Jina…
//     (Base URL + модель + ключ, ключ хранится в data/config.json и скрыт);
//   * Тестовый — проверка пайплайна без сети (векторы без смысла!).
//
// «Сохранённые подключения»: можно держать набор «url + модель» под разными
// именами (даже если url один и тот же) и переключаться одним кликом.
// Ключ API в подключениях не хранится — он общий у облачного провайдера.
//
// Список моделей подгружается с самого сервера (кнопка «Модели»):
// Ollama /api/tags, иначе /v1/models; для облака /v1/models с ключом.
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

/** Короткая подпись типа сервера (не тянем серверный lib/config в клиент). */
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
  /** Переход на другую вкладку (например, в «Индексацию»). */
  onGo: (tab: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState("");
  // Список моделей, подгруженный с сервера (для выпадающего списка).
  const [models, setModels] = useState<string[] | null>(null);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  // Подпись нового сохраняемого подключения.
  const [connectionName, setConnectionName] = useState("");

  // Снимок настроек блоков на момент открытия: если пользователь вернул
  // всё как было, кнопка пропадает (переиндексировать нечего).
  const baseline = useRef<Record<string, string> | null>(null);
  useEffect(() => {
    if (!config || baseline.current) return;
    baseline.current = {
      provider: JSON.stringify(config.embedding.provider),
      local: JSON.stringify([config.embedding.ollama.baseUrl, config.embedding.ollama.model]),
      api: JSON.stringify([config.embedding.openai.baseUrl, config.embedding.openai.model]),
    };
  }, [config]);
  /** Отличаются ли настройки блока от исходных? */
  function changed(block: string, value: unknown): boolean {
    if (!baseline.current) return false;
    return JSON.stringify(value) !== baseline.current[block];
  }

  // Сужаем тип один раз: ниже по коду cfg гарантированно не null.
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

  /** Сохранить кусок конфига и перечитать. */
  async function save(patch: Record<string, unknown>) {
    setError(null);
    try {
      await fetchJson("/api/config", { method: "PUT", body: JSON.stringify(patch) });
      reload();

    } catch (err) {
      setError((err as Error).message);
    }
  }


  /** Переключение провайдера в выпадающем списке. */
  async function switchProvider(id: ProviderId) {
    setModels(null);
    setModelsError(null);
    await save({ embedding: { provider: id } });
  }

  /** Подтянуть список моделей с текущего сервера. */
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

  /** Сохранить текущее подключение в список. */
  async function saveConnection() {
    if (provider === "mock") {
      setError(t("Тестовому провайдеру подключение не нужно."));
      return;
    }
    // Дубликаты не плодим: тот же тип + url + модель.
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

  /** Применить сохранённое подключение (URL + модель + тип). */
  async function applyConnection(conn: SavedConnection) {
    const patch =
      conn.provider === "ollama"
        ? { embedding: { provider: "ollama", ollama: { baseUrl: conn.baseUrl, model: conn.model } } }
        : { embedding: { provider: "openai", openai: { baseUrl: conn.baseUrl, model: conn.model } } };
    await save(patch);
  }

  /** Удалить подключение из списка. */
  async function removeConnection(conn: SavedConnection) {
    await save({
      embedding: {
        savedConnections: cfg.embedding.savedConnections.filter((c) => c.id !== conn.id),
      },
    });
  }

  /**
   * Сохранение настроек текущего провайдера.
   * Ключ отправляем ТОЛЬКО если он введён в поле — иначе сервер «не трогает» старый.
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

  /** Пробный запрос: один короткий текст -> dim и задержка. */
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

  /** Сохранить модель текущего провайдера. */
  async function saveModel(model: string) {
    if (provider === "ollama") await save({ embedding: { ollama: { model } } });
    else await save({ embedding: { openai: { model } } });
  }

  /**
   * Поле модели: пока список не загружен — обычный ввод вручную;
   * после «Модели» — настоящий выпадающий список (как «часы/дни»),
   * выбор сохраняется сразу. «✎» возвращает ручной ввод.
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

  /** Кнопка «Модели» + подпись результата (общая для локального и API). */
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
      {/* --- Провайдер: выпадающий список --- */}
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

      {/* --- Локальный сервер --- */}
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

      {/* --- Облачный API --- */}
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

      {/* --- Тестовый провайдер --- */}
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

      {/* --- Сохранённые подключения --- */}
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

      {/* --- Проверка и сохранение --- */}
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
