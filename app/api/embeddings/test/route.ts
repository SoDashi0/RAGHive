// =============================================================================
// app/api/embeddings/test/route.ts - testing the embedder from the UI.
//
// Accepts PARTIAL settings (what was just typed in the form) and sends one
// short probe text. Nothing is saved - so settings can be checked BEFORE
// saving without risking the working config.
// Returns the vector dimension and latency - instantly showing if it is alive.
// =============================================================================

import { NextResponse } from "next/server";
import { loadConfig } from "@/lib/config";
import { EmbeddingProviderId } from "@/lib/types";
import { getEmbedder } from "@/lib/embeddings";
import { setLang, t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    provider?: EmbeddingProviderId;
    baseUrl?: string;
    model?: string;
    apiKey?: string;
    dim?: number;
  };

  try {
    const saved = await loadConfig();
    setLang(saved.language);
    const provider = body.provider ?? saved.embedding.provider;

    // Build a "virtual" config: what was typed in the form on top of the saved one.
    const testConfig = {
      ...saved,
      embedding: {
        ...saved.embedding,
        provider,
        ollama: {
          ...saved.embedding.ollama,
          ...(provider === "ollama" ? { baseUrl: body.baseUrl ?? saved.embedding.ollama.baseUrl, model: body.model ?? saved.embedding.ollama.model } : {}),
        },
        openai: {
          ...saved.embedding.openai,
          ...(provider === "openai"
            ? {
                baseUrl: body.baseUrl ?? saved.embedding.openai.baseUrl,
                model: body.model ?? saved.embedding.openai.model,
                // An empty key in the form means "use the saved one".
                apiKey: body.apiKey || saved.embedding.openai.apiKey,
              }
            : {}),
        },
        mock: {
          ...saved.embedding.mock,
          ...(provider === "mock" && body.dim ? { dim: body.dim } : {}),
        },
      },
    };

    const embedder = getEmbedder(testConfig);
    const t0 = Date.now();
    const [vector] = await embedder.embed([t("проверка связи")]);
    const latencyMs = Date.now() - t0;

    return NextResponse.json({
      ok: true,
      provider,
      model: embedder.model,
      dim: vector.length,
      latencyMs,
      message: `${embedder.model}: dim=${vector.length}, ${t("ответ за {ms} мс", { ms: latencyMs })}`,
    });
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 400 });
  }
}
