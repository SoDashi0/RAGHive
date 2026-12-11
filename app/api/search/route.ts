// =============================================================================
// app/api/search/route.ts - semantic (and hybrid) search over the base.
// GET ?q=...&limit=&source=&collection=&agent=
//
// The same endpoint is used by the UI sandbox and by the MCP server for
// opencode - one logic, identical results.
//
// Modes from the settings (Search tab):
//   off - meaning only (vectors);
//   a   - plus lexical re-ranking of the found chunks (BM25, fast);
//   b   - plus full-text search over the whole Qdrant collection (better).
// The threshold and smart cutoff apply to the final weight.
// =============================================================================

import { NextResponse } from "next/server";
import { t } from "@/lib/i18n";
import { loadConfig } from "@/lib/config";
import { getEmbedder } from "@/lib/embeddings";
import { QdrantClient } from "@/lib/qdrant";
import { clamp, filterByCutoff } from "@/lib/retrieval";
import { bm25Scores, fuseScores, normalizeScores, rawTokens } from "@/lib/hybrid";

export const dynamic = "force-dynamic";

/** Collections whose text index was already checked/created (per-process cache). */
const textIndexReady = new Set<string>();

/** Create the full-text index on payload.text once per collection. */
async function ensureTextIndex(qdrant: QdrantClient, collection: string): Promise<void> {
  if (textIndexReady.has(collection)) return;
  if (!(await qdrant.hasPayloadIndex(collection, "text"))) {
    await qdrant.createPayloadTextIndex(collection, "text");
  }
  textIndexReady.add(collection);
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const query = (searchParams.get("q") ?? "").trim();
  const source = searchParams.get("source") ?? undefined;
  const collectionParam = searchParams.get("collection")?.trim();

  if (!query) {
    return NextResponse.json({ error: t("Пустой запрос") }, { status: 400 });
  }

  try {
    const config = await loadConfig();
    const embedder = getEmbedder(config);
    const hybrid = config.retrieval.hybrid;

    // The query vector is computed by the SAME embedder that indexed the base.
    const [vector] = await embedder.embed([query]);

    // Limit: a request parameter can only REDUCE the result.
    // The ceiling is the app setting, so an external agent (opencode/MCP)
    // cannot request more than the user configured.
    const limitParam = searchParams.get("limit");
    const requested = limitParam !== null ? Number(limitParam) : config.retrieval.limit;
    const limit = Math.round(clamp(Math.min(requested, config.retrieval.limit), 1, 100));

    const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);

    // Collection: the configured one by default, but another can be picked.
    let collection = config.qdrant.collection;
    if (collectionParam) {
      const available = await qdrant.listCollections();
      if (!available.includes(collectionParam)) {
        return NextResponse.json(
          { error: `Коллекция «${collectionParam}» не найдена` },
          { status: 404 },
        );
      }
      collection = collectionParam;
    }

    // AI (opencode) access to collections: applies ONLY to requests from the MCP
    // bridge (agent=1). Web search in the console itself is not restricted.
    const forAgent = searchParams.get("agent") === "1";
    if (forAgent && config.collectionAccess.disabled.includes(collection)) {
      return NextResponse.json(
        { error: t("Коллекция «{name}» отключена для ИИ в RAGHive.", { name: collection }) },
        { status: 403 },
      );
    }

    // Substring source filter: "notes" also finds D:\notes\project.
    // Qdrant filters by exact value, so matching paths from the config are
    // collected first, and the raw value is kept for an already removed source.
    const sourcePaths = source
      ? [
          ...new Set([
            ...config.sources
              .map((s) => s.path)
              .filter((p) => p.toLowerCase().includes(source.toLowerCase())),
            source,
          ]),
        ]
      : undefined;

    // In hybrid mode take more candidates: re-ranking needs something to choose from.
    const candidateLimit =
      hybrid.mode === "off" ? limit : Math.min(100, Math.max(40, limit * 5));

    // Take the top N WITHOUT a threshold: that shows the best weight and how many were dropped.
    const dense = await qdrant.searchPoints(collection, vector, candidateLimit, sourcePaths);
    const maxScore = dense.length ? Math.max(...dense.map((hit) => hit.score)) : 0;

    // Candidates: id -> payload + semantic weight (the word weight appears in hybrid).
    const candidates = new Map<string, { payload: Record<string, unknown>; denseScore: number }>();
    for (const hit of dense) candidates.set(hit.id, { payload: hit.payload, denseScore: hit.score });

    let keywordNote: string | undefined;

    // Mode B: add points found by exact words through the full-text index.
    if (hybrid.mode === "b") {
      try {
        await ensureTextIndex(qdrant, collection);
        // One token per request: independent of how MatchText treats a string.
        // NO stemming here: the Qdrant text index stores words as they are.
        const tokens = [...new Set(rawTokens(query))].slice(0, 4);
        for (const token of tokens) {
          const points = await qdrant.scrollByText(collection, token, 15, sourcePaths);
          for (const point of points) {
            const id = String(point.id);
            if (!candidates.has(id)) {
              candidates.set(id, { payload: point.payload ?? {}, denseScore: 0 });
            }
          }
        }
      } catch (err) {
        // The text pre-fetch must not fail the whole search: fall back to mode A.
        keywordNote = `полнотекстовый поиск недоступен: ${(err as Error).message}`;
      }
    }

    // Assembling the final weights.
    const list = [...candidates.entries()];
    let maxLexical = 0;
    let scored: {
      id: string;
      payload: Record<string, unknown>;
      denseScore: number;
      lexicalScore: number;
      score: number;
    }[];

    if (hybrid.mode === "off") {
      scored = list.map(([id, c]) => ({
        id,
        payload: c.payload,
        denseScore: c.denseScore,
        lexicalScore: 0,
        score: c.denseScore,
      }));
    } else {
      const lexicalRaw = bm25Scores(
        query,
        list.map(([, c]) => String(c.payload.text ?? "")),
      );
      const lexical = normalizeScores(lexicalRaw);
      maxLexical = lexical.length ? Math.max(...lexical) : 0;
      const fused = fuseScores(
        list.map(([, c]) => c.denseScore),
        lexical,
        hybrid.weight,
      );
      scored = list.map(([id, c], i) => ({
        id,
        payload: c.payload,
        denseScore: c.denseScore,
        lexicalScore: lexical[i],
        score: fused[i],
      }));
      scored.sort((a, b) => b.score - a.score);
    }

    // First the top-limit window, then the cutoff - as in the normal mode.
    const windowed = scored.slice(0, limit);
    const { cutoff, kept, dropped } = filterByCutoff(windowed, config.retrieval);

    return NextResponse.json({
      query,
      collection,
      dim: vector.length,
      hybrid: hybrid.mode,
      maxScore,
      maxLexical,
      cutoff,
      dropped,
      ...(keywordNote ? { note: keywordNote } : {}),
      results: kept.map((hit) => ({
        score: hit.score,
        denseScore: hit.denseScore,
        lexicalScore: hit.lexicalScore,
        text: String(hit.payload.text ?? ""),
        source: String(hit.payload.source ?? ""),
        relPath: String(hit.payload.rel_path ?? ""),
        chunkIndex: Number(hit.payload.chunk_index ?? 0),
        indexedAt: String(hit.payload.indexed_at ?? ""),
      })),
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
