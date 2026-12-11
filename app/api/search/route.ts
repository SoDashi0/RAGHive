// =============================================================================
// app/api/search/route.ts — семантический (и гибридный) поиск по базе.
// GET ?q=...&limit=&source=&collection=
//
// Это тот самый инструмент, которым пользуется и песочница в UI,
// и MCP-сервер для opencode — одна и та же логика, одинаковые результаты.
//
// Режимы из настроек (вкладка «Поиск»):
//   off — только смысл (векторы);
//   a   — плюс лексическое переранжирование найденных кусков (BM25, быстро);
//   b   — плюс полнотекстовый поиск по всей коллекции в Qdrant (качественнее).
// Порог и умная отсечка применяются к итоговому весу.
// =============================================================================

import { NextResponse } from "next/server";
import { t } from "@/lib/i18n";
import { loadConfig } from "@/lib/config";
import { getEmbedder } from "@/lib/embeddings";
import { QdrantClient } from "@/lib/qdrant";
import { clamp, filterByCutoff } from "@/lib/retrieval";
import { bm25Scores, fuseScores, normalizeScores, rawTokens } from "@/lib/hybrid";

export const dynamic = "force-dynamic";

/** Коллекции, у которых мы уже проверили/создали текстовый индекс (кэш на процесс). */
const textIndexReady = new Set<string>();

/** Один раз на коллекцию создаём полнотекстовый индекс по payload.text. */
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

    // Вектор запроса считаем ТЕМ ЖЕ эмбеддером, что индексировал базу.
    const [vector] = await embedder.embed([query]);

    // Лимит: параметр запроса может только УМЕНЬШИТЬ выдачу.
    // Потолок - значение из настроек приложения, чтобы внешний агент
    // (opencode/MCP) не мог запросить больше, чем пользователь настроил.
    const limitParam = searchParams.get("limit");
    const requested = limitParam !== null ? Number(limitParam) : config.retrieval.limit;
    const limit = Math.round(clamp(Math.min(requested, config.retrieval.limit), 1, 100));

    const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);

    // Коллекция: по умолчанию настроенная в консоли, но можно выбрать другую.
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

    // Доступ ИИ (opencode) к коллекциям: действует ТОЛЬКО на запросы от MCP-моста
    // (agent=1). Веб-поиск в самой консоли не ограничивается.
    const forAgent = searchParams.get("agent") === "1";
    if (forAgent && config.collectionAccess.disabled.includes(collection)) {
      return NextResponse.json(
        { error: t("Коллекция «{name}» отключена для ИИ в RAGHive.", { name: collection }) },
        { status: 403 },
      );
    }

    // Подстрочный фильтр источника: «TAVERN» находит E:\TAVERN_LORE_FILE.
    // Qdrant фильтрует по точному значению, поэтому сначала находим подходящие
    // пути в конфиге, а само значение оставляем на случай удалённого источника.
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

    // В гибридном режиме берём больше кандидатов: переранжированию нужно из чего выбирать.
    const candidateLimit =
      hybrid.mode === "off" ? limit : Math.min(100, Math.max(40, limit * 5));

    // Берём top-N БЕЗ порога: так видно лучший вес и сколько отсеяно.
    const dense = await qdrant.searchPoints(collection, vector, candidateLimit, sourcePaths);
    const maxScore = dense.length ? Math.max(...dense.map((hit) => hit.score)) : 0;

    // Кандидаты: id -> payload + смысловой вес (словесный вес появится в гибриде).
    const candidates = new Map<string, { payload: Record<string, unknown>; denseScore: number }>();
    for (const hit of dense) candidates.set(hit.id, { payload: hit.payload, denseScore: hit.score });

    let keywordNote: string | undefined;

    // Режим B: добавляем точки, найденные по точным словам через полнотекстовый индекс.
    if (hybrid.mode === "b") {
      try {
        await ensureTextIndex(qdrant, collection);
        // По одному токену за запрос: не зависим от трактовки MatchText.
        // Здесь БЕЗ стемминга: текстовый индекс Qdrant хранит слова как есть.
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
        // Текстовый префетч не должен валить весь поиск: работаем как режим A.
        keywordNote = `полнотекстовый поиск недоступен: ${(err as Error).message}`;
      }
    }

    // Сборка итоговых весов.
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

    // Сначала окно top-limit, потом отсечка — как и в обычном режиме.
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
