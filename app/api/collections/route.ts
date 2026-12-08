// =============================================================================
// app/api/collections/route.ts — коллекции Qdrant: список и управление.
//
// GET  -> все коллекции с состоянием:
//         { name, pointsCount, dim, active, enabledForAi, deletable, guessed }
//   * enabledForAi — доступ ИИ (opencode) к коллекции; это НЕ удаление;
//   * deletable    — можно ли удалить: только «наши» коллекции (созданные
//                    RAGHive или импортированные через неё). Для старых это
//                    ПРИБЛИЗИТЕЛЬНАЯ оценка по структуре payload (guessed=true).
//
// POST { action: "toggle", name, enabled } -> включить/выключить доступ ИИ
// POST { action: "delete", name }          -> удалить коллекцию из Qdrant
//      (только «свою» и не активную в конфиге).
//
// Доступ ИИ действует ТОЛЬКО на opencode: веб-поиск в консоли не ограничен.
// =============================================================================

import { NextResponse } from "next/server";
import { loadConfig, saveConfig } from "@/lib/config";
import { QdrantClient } from "@/lib/qdrant";
import { loadRegistry, unregisterCollection } from "@/lib/collection-registry";
import { t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

/** Коллекция + всё, что нужно карточке в «Обзоре». */
interface CollectionInfo {
  name: string;
  pointsCount: number;
  dim?: number;
  active: boolean;
  enabledForAi: boolean;
  deletable: boolean;
  /** true = «наша» коллекция определена приблизительно по payload. */
  guessed: boolean;
}

/** Наши коллекции узнаём по схеме payload: text + rel_path/chunk_index. */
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
        // Приблизительная оценка для старых коллекций: у наших своя схема payload.
        try {
          const point = await qdrant.samplePoint(name);
          guessed = looksLikeOurs(point?.payload);
          deletable = guessed;
        } catch {
          // не смогли прочитать точку - считаем чужой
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

    // --- Включить/выключить доступ ИИ (это НЕ удаление) ---
    if (body.action === "toggle") {
      const disabled = new Set(config.collectionAccess.disabled);
      if (body.enabled === false) disabled.add(name);
      else disabled.delete(name);
      config.collectionAccess.disabled = [...disabled];
      await saveConfig(config);
      return NextResponse.json({ name, enabledForAi: body.enabled !== false });
    }

    // --- Удалить коллекцию (только свою и не активную) ---
    if (body.action === "delete") {
      if (name === config.qdrant.collection) {
        return NextResponse.json(
          { error: t("Это активная коллекция. Сначала выбери другую в «Настройках».") },
          { status: 400 },
        );
      }

      // Проверяем «своя ли» тем же способом, что и в списке.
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
