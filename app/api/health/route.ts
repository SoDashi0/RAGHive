// =============================================================================
// app/api/health/route.ts - one check for the whole environment.
// The old bat file's "preparation" step, but as data: the UI draws badges, so
// there is no need to read a console - statuses are always visible.
// =============================================================================

import { NextResponse } from "next/server";
import { t } from "@/lib/i18n";
import { loadConfig } from "@/lib/config";
import { QdrantClient } from "@/lib/qdrant";
import { loadCollectionMeta } from "@/lib/collection-meta";
import { findOpenCodeProcesses } from "@/lib/opencode-process";

export const dynamic = "force-dynamic";

/** Local server check: Ollama (/api/tags) or OpenAI-compatible (/v1/models). */
async function checkLocal(baseUrl: string, model: string) {
  const base = baseUrl.replace(/\/+$/, "");
  // 1. Ollama?
  try {
    const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const data = await res.json();
      const models: string[] = (data?.models ?? []).map((m: { name: string }) => m.name);
      // Ollama appends ":latest" to untagged models - account for both.
      const wanted = model.split(":")[0];
      const found = models.some((m) => m === model || m.split(":")[0] === wanted);
      return {
        ok: found,
        models,
        error: found ? undefined : `Модель «${model}» не найдена. Скачай: ollama pull ${model}`,
      };
    }
  } catch {
    // Not Ollama (or not running) - try the OpenAI-compatible model list.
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
      // Model "fingerprint" from the metadata file, so the UI can warn about
      // a mismatch BEFORE indexing starts.
      meta: meta
        ? { provider: meta.provider, model: meta.model, dim: meta.dim, createdAt: meta.createdAt }
        : null,
    };
  } catch (err) {
    collection = { error: (err as Error).message };
  }

  // --- Embedder: for ollama check the service and model, mock is always alive ---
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
    // Whether opencode runs: the badge in the header opens/focuses it.
    opencode: { running: (await findOpenCodeProcesses()).length > 0 },
  });
}
