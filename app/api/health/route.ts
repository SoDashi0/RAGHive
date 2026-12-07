// =============================================================================
// app/api/health/route.ts — единая проверка всего окружения.
// Это «шаг [0/6] Подготовка» из твоего старого батника, только в виде данных:
// UI рисует бейджи, а тебе больше не нужно читать консоль — статусы видны всегда.
// =============================================================================

import { NextResponse } from "next/server";
import { t } from "@/lib/i18n";
import { loadConfig } from "@/lib/config";
import { QdrantClient } from "@/lib/qdrant";
import { loadCollectionMeta } from "@/lib/collection-meta";
import { findOpenCodeProcesses } from "@/lib/opencode-process";

export const dynamic = "force-dynamic";

/** Проверка локального сервера: Ollama (/api/tags) или OpenAI-совместимый (/v1/models). */
async function checkLocal(baseUrl: string, model: string) {
  const base = baseUrl.replace(/\/+$/, "");
  // 1. Ollama?
  try {
    const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const data = await res.json();
      const models: string[] = (data?.models ?? []).map((m: { name: string }) => m.name);
      // Ollama дописывает ":latest" к моделям без тега — учитываем оба варианта.
      const wanted = model.split(":")[0];
      const found = models.some((m) => m === model || m.split(":")[0] === wanted);
      return {
        ok: found,
        models,
        error: found ? undefined : `Модель «${model}» не найдена. Скачай: ollama pull ${model}`,
      };
    }
  } catch {
    // Не Ollama (или не запущен) — пробуем OpenAI-совместимый список моделей.
  }
  // 2. vLLM / LM Studio / llama.cpp?
  try {
    const apiBase = base.endsWith("/v1") ? base : `${base}/v1`;
    const res = await fetch(`${apiBase}/models`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status} от ${apiBase}/models` };
    const data = await res.json();
    const models: string[] = (data?.data ?? []).map((m: { id: string }) => m.id);
    const found = models.includes(model);
    return {
      ok: found,
      models,
      error: found ? undefined : `Модель «${model}» не найдена на локальном сервере.`,
    };
  } catch (err) {
    return { ok: false, error: `Локальный сервер не отвечает: ${(err as Error).message}` };
  }
}

export async function GET() {
  const config = await loadConfig();

  // --- Qdrant ---
  const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);
  let qdrantOk = false;
  let qdrantVersion: string | undefined;
  let collection: Record<string, unknown> = {};
  try {
    const ping = await qdrant.ping();
    qdrantOk = Boolean(ping);
    qdrantVersion = ping?.version;
    const info = await qdrant.collectionInfo(config.qdrant.collection);
    const meta = await loadCollectionMeta();
    collection = {
      exists: info.exists,
      dim: info.dim,
      pointsCount: info.pointsCount,
      // «Отпечаток» модели из мета-файла — так UI может предупредить
      // о несовпадении ДО запуска индексации.
      meta: meta
        ? { provider: meta.provider, model: meta.model, dim: meta.dim, createdAt: meta.createdAt }
        : null,
    };
  } catch (err) {
    collection = { error: (err as Error).message };
  }

  // --- Эмбеддер: для ollama проверяем сервис и модель, mock всегда жив ---
  let embedding: Record<string, unknown> = { provider: config.embedding.provider };
  if (config.embedding.provider === "ollama") {
    embedding = {
      provider: "ollama",
      ...await checkLocal(config.embedding.ollama.baseUrl, config.embedding.ollama.model),
    };
  } else if (config.embedding.provider === "mock") {
    embedding = { provider: "mock", ok: true };
  } else {
    embedding = {
      provider: "openai",
      ok: Boolean(config.embedding.openai.apiKey),
      error: config.embedding.openai.apiKey
        ? undefined
        : t("Не задан API-ключ — введи его на вкладке «Эмбеддер» и нажми «Проверить»."),
    };
  }

  return NextResponse.json({
    ok: qdrantOk,
    qdrant: { ok: qdrantOk, version: qdrantVersion, url: config.qdrant.url },
    embedding,
    collection,
    // Запущен ли opencode: бейдж в шапке открывает/выводит его.
    opencode: { running: (await findOpenCodeProcesses()).length > 0 },
  });
}
