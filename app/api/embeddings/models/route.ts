// =============================================================================
// app/api/embeddings/models/route.ts — список моделей у сервера эмбеддингов.
//
// POST { provider?, baseUrl?, apiKey? } -> { models: string[], via, error? }
//
// Локальный сервер: сначала Ollama /api/tags, если не она — /v1/models
// (vLLM, LM Studio, llama.cpp).
// Облачный API: /v1/models с Bearer-ключом (если ключ не передан — берём сохранённый).
//
// Нужно вкладке «Эмбеддер», чтобы не вводить имя модели руками.
// =============================================================================

import { NextResponse } from "next/server";
import { t } from "@/lib/i18n";
import { loadConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

/** Нормализовать базу в «.../v1». */
function apiBase(base: string): string {
  return base.endsWith("/v1") ? base : `${base}/v1`;
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    provider?: "ollama" | "openai" | "mock";
    baseUrl?: string;
    apiKey?: string;
  };
  const config = await loadConfig();
  const provider = body.provider ?? config.embedding.provider;

  if (provider === "mock") {
    return NextResponse.json({ models: [], via: "mock" });
  }

  const base = (
    provider === "ollama"
      ? body.baseUrl ?? config.embedding.ollama.baseUrl
      : body.baseUrl ?? config.embedding.openai.baseUrl
  ).replace(/\/+$/, "");

  // --- Локальный сервер ---
  if (provider === "ollama") {
    try {
      const res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const data = await res.json();
        const models = (data?.models ?? [])
          .map((m: { name: string }) => m.name)
          .sort() as string[];
        return NextResponse.json({ models, via: "ollama" });
      }
    } catch {
      // Не Ollama — ниже попробуем OpenAI-совместимый список.
    }
    try {
      const res = await fetch(`${apiBase(base)}/models`, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) {
        return NextResponse.json({
          models: [],
          via: "openai",
          error: `HTTP ${res.status} от ${apiBase(base)}/models`,
        });
      }
      const data = await res.json();
      const models = (data?.data ?? []).map((m: { id: string }) => m.id).sort() as string[];
      return NextResponse.json({ models, via: "openai" });
    } catch (err) {
      return NextResponse.json({
        models: [],
        via: null,
        error: `Локальный сервер не отвечает: ${(err as Error).message}`,
      });
    }
  }

  // --- Облачный API ---
  const key = body.apiKey || config.embedding.openai.apiKey;
  if (!key) {
    return NextResponse.json({ models: [], via: "openai", error: t("Не задан API-ключ") });
  }
  try {
    const res = await fetch(`${apiBase(base)}/models`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      return NextResponse.json({
        models: [],
        via: "openai",
        error: `HTTP ${res.status} от ${apiBase(base)}/models`,
      });
    }
    const data = await res.json();
    const models = (data?.data ?? []).map((m: { id: string }) => m.id).sort() as string[];
    return NextResponse.json({ models, via: "openai" });
  } catch (err) {
    return NextResponse.json({
      models: [],
      via: null,
      error: `API не отвечает: ${(err as Error).message}`,
    });
  }
}
