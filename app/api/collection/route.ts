// =============================================================================
// app/api/collection/route.ts - managing the Qdrant collection.
// GET  -> statistics + model "fingerprint" metadata
// POST { action: "recreate" } -> delete the collection and create it anew for
//      the current embedder; the manifest is reset - all files are reindexed.
//      This is the README "red button": needed only when the model changes.
// =============================================================================

import { NextResponse } from "next/server";
import { t } from "@/lib/i18n";
import { loadConfig } from "@/lib/config";
import { QdrantClient } from "@/lib/qdrant";
import { loadCollectionMeta, saveCollectionMeta, clearCollectionMeta } from "@/lib/collection-meta";
import { getEmbedder, resolveDim } from "@/lib/embeddings";
import { resetManifest } from "@/lib/manifest";
import { registerCollection } from "@/lib/collection-registry";

export const dynamic = "force-dynamic";

export async function GET() {
  const config = await loadConfig();
  const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);
  const info = await qdrant.collectionInfo(config.qdrant.collection);
  const meta = await loadCollectionMeta();
  return NextResponse.json({
    collection: config.qdrant.collection,
    ...info,
    meta,
  });
}

export async function POST(req: Request) {
  const { action } = (await req.json().catch(() => ({}))) as { action?: string };
  if (action !== "recreate") {
    return NextResponse.json({ error: t("Неизвестное действие") }, { status: 400 });
  }

  try {
    const config = await loadConfig();
    const embedder = getEmbedder(config);
    const dim = await resolveDim(embedder); // also checks that the embedder is alive
    const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);

    await qdrant.deleteCollection(config.qdrant.collection);
    await qdrant.createCollection(config.qdrant.collection, dim);
    await registerCollection(config.qdrant.collection, "recreate");
    await resetManifest();
    await saveCollectionMeta({
      provider: embedder.providerId as never,
      model: embedder.model,
      dim,
      createdAt: new Date().toISOString(),
    });
    return NextResponse.json({
      recreated: true,
      dim,
      message: `Коллекция «${config.qdrant.collection}» создана заново (dim=${dim}). Запусти индексацию.`,
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
