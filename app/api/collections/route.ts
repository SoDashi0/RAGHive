// =============================================================================
// app/api/collections/route.ts — список всех коллекций Qdrant.
// GET -> { collections: [{ name, pointsCount, dim }] }
// Нужен окну экспорта: там можно выбрать несколько «векторных баз» сразу.
// =============================================================================

import { NextResponse } from "next/server";
import { loadConfig } from "@/lib/config";
import { QdrantClient } from "@/lib/qdrant";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const config = await loadConfig();
    const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);
    const names = await qdrant.listCollections();
    const collections = [];
    for (const name of names.sort()) {
      const info = await qdrant.collectionInfo(name).catch(() => ({ exists: false } as never));
      collections.push({
        name,
        pointsCount: (info as { pointsCount?: number }).pointsCount ?? 0,
        dim: (info as { dim?: number }).dim,
      });
    }
    return NextResponse.json({ collections });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
