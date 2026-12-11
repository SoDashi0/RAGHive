// =============================================================================
// app/api/collections/route.ts - Qdrant collections: list and management.
//
// GET  -> all collections with their state:
//         { name, pointsCount, dim, active, enabledForAi, deletable, guessed }
//   * enabledForAi - AI (opencode) access to the collection; this is NOT deletion;
//   * deletable    - whether it can be deleted: only "our" collections (created
//                    by RAGHive or imported through it). For old ones this is
//                    an APPROXIMATE check of the payload structure (guessed=true).
//
// POST { action: "toggle", name, enabled } -> enable/disable AI access
// POST { action: "delete", name }          -> delete a collection from Qdrant
//      (only "own" and not the active one in the config).
//
// AI access applies ONLY to opencode: web search in the console is unrestricted.
// =============================================================================

import { NextResponse } from "next/server";
import { loadConfig, saveConfig } from "@/lib/config";
import { QdrantClient } from "@/lib/qdrant";
import { loadRegistry, unregisterCollection } from "@/lib/collection-registry";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

/** A collection plus everything the Overview card needs. */
interface CollectionInfo {
  name: string;
  pointsCount: number;
  dim?: number;
  active: boolean;
  enabledForAi: boolean;
  deletable: boolean;
  /** true = "our" collection was identified approximately from the payload. */
  guessed: boolean;
}

/** Our collections are recognized by the payload schema: text + rel_path/chunk_index. */
function looksLikeOurs(payload: Record<string, unknown> | undefined): boolean {
  if (!payload) return false;
  return typeof payload.text === "string" && ("rel_path" in payload || "chunk_index" in payload);
}

export async function GET() {
  try {
    const config = await loadConfig();
    const registry = await loadRegistry();
    const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);
    const names = await qdrant.listCollections();

    const collections: CollectionInfo[] = [];
    for (const name of names.sort()) {
      const info = await qdrant.collectionInfo(name).catch(() => ({ exists: false } as never));
      const pointsCount = (info as { pointsCount?: number }).pointsCount ?? 0;

      let deletable = registry.some((record) => record.name === name);
      let guessed = false;
      if (!deletable && pointsCount > 0) {
        // Approximate check for old collections: ours have their own payload schema.
        try {
          const point = await qdrant.samplePoint(name);
          guessed = looksLikeOurs(point?.payload);
          deletable = guessed;
        } catch {
          // could not read the point - treat it as someone else's
        }
      }

      collections.push({
        name,
        pointsCount,
        dim: (info as { dim?: number }).dim,
        active: name === config.qdrant.collection,
        enabledForAi: !config.collectionAccess.disabled.includes(name),
        deletable,
        guessed,
      });
    }

    return NextResponse.json({ collections });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    action?: string;
    name?: string;
    enabled?: boolean;
  };
  const name = String(body.name ?? "").trim();
  if (!name) return NextResponse.json({ error: t("Не указано имя коллекции") }, { status: 400 });

  try {
    const config = await loadConfig();
    const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);

    // --- Enable/disable AI access (this is NOT deletion) ---
    if (body.action === "toggle") {
      const disabled = new Set(config.collectionAccess.disabled);
      if (body.enabled === false) disabled.add(name);
      else disabled.delete(name);
      config.collectionAccess.disabled = [...disabled];
      await saveConfig(config);
      return NextResponse.json({ name, enabledForAi: body.enabled !== false });
    }

    // --- Delete a collection (own and non-active only) ---
    if (body.action === "delete") {
      if (name === config.qdrant.collection) {
        return NextResponse.json(
          { error: t("Это активная коллекция. Сначала выбери другую в «Настройках».") },
          { status: 400 },
        );
      }

      // Check "is it ours" the same way as in the list.
      const registry = await loadRegistry();
      let ours = registry.some((record) => record.name === name);
      if (!ours) {
        try {
          const point = await qdrant.samplePoint(name);
          ours = looksLikeOurs(point?.payload);
        } catch {
          ours = false;
        }
      }
      if (!ours) {
        return NextResponse.json(
          { error: t("Эту коллекцию создала не RAGHive — удалять её отсюда нельзя.") },
          { status: 403 },
        );
      }

      await qdrant.deleteCollection(name);
      await unregisterCollection(name);
      config.collectionAccess.disabled = config.collectionAccess.disabled.filter((n) => n !== name);
      await saveConfig(config);
      return NextResponse.json({ deleted: name });
    }

    return NextResponse.json({ error: t("Неизвестное действие") }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
