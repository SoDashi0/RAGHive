// =============================================================================
// app/api/search/route.ts — семантический поиск по базе (GET ?q=...&limit=&source=).
// Это тот самый инструмент, которым пользуется и песочница в UI,
// и MCP-сервер для opencode — одна и та же логика, одинаковые результаты.
//
// Порог и умная отсечка берутся из настроек (вкладка «Поиск»), поэтому
// настройка влияет и на то, что вставляет себе opencode через MCP.
// limit можно переопределить параметром запроса (так делает MCP-агент).
// =============================================================================

import { NextResponse } from "next/server";
import { loadConfig } from "@/lib/config";
import { getEmbedder } from "@/lib/embeddings";
import { QdrantClient } from "@/lib/qdrant";
import { clamp, filterByCutoff } from "@/lib/retrieval";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const query = (searchParams.get("q") ?? "").trim();
  const source = searchParams.get("source") ?? undefined;
  const collectionParam = searchParams.get("collection")?.trim();

  if (!query) {
    return NextResponse.json({ error: "Пустой запрос" }, { status: 400 });
  }

  try {
    const config = await loadConfig();
    const embedder = getEmbedder(config);

    // Вектор запроса считаем ТЕМ ЖЕ эмбеддером, что индексировал базу —
    // иначе сравнивать векторы бессмысленно (разные пространства).
    const [vector] = await embedder.embed([query]);

    // Лимит: параметр запроса важнее настройки, но не выходим за 1..100.
    const limitParam = searchParams.get("limit");
    const requested = limitParam !== null ? Number(limitParam) : config.retrieval.limit;
    const limit = Math.round(clamp(requested, 1, 100));

    const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);

    // Коллекция: по умолчанию настроенная в консоли, но можно выбрать другую
    // (вкладка «Поиск»). Несуществующую не принимаем.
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

    // Берём top-limit БЕЗ порога: так видно лучший вес и сколько отсеяно
    // (а не молча пустую выдачу от Qdrant).
    const hits = await qdrant.searchPoints(collection, vector, limit, source || undefined);
    const { maxScore, cutoff, kept, dropped } = filterByCutoff(hits, config.retrieval);

    return NextResponse.json({
      query,
      collection,
      dim: vector.length,
      maxScore,
      cutoff,
      dropped,
      results: kept.map((hit) => ({
        score: hit.score,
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
