// =============================================================================
// app/api/export/route.ts — экспорт чанков в JSON.
//
// GET  -> { downloadsDir, settings }  (окно экспорта показывает путь загрузок)
// POST -> выгружает выбранные коллекции в выбранную папку.
//   body: { collections: string[], withVectors?: boolean,
//           destination: { mode: "downloads"|"custom"|"path", path?: string } }
// После экспорта выбор запоминается в конфиге (exportSettings).
// =============================================================================

import { NextResponse } from "next/server";
import { t } from "@/lib/i18n";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { loadConfig, saveConfig } from "@/lib/config";
import { QdrantClient } from "@/lib/qdrant";
import { loadCollectionMeta } from "@/lib/collection-meta";
import { exportCollections } from "@/lib/exporter";

export const dynamic = "force-dynamic";

/** Папка загрузок текущего пользователя (на Windows: <дом>\\Downloads). */
function downloadsDir(): string {
  return path.join(os.homedir(), "Downloads");
}

export async function GET() {
  const config = await loadConfig();
  return NextResponse.json({
    downloadsDir: downloadsDir(),
    settings: config.exportSettings,
  });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    collections?: string[];
    withVectors?: boolean;
    destination?: { mode?: "downloads" | "custom" | "path"; path?: string };
  };

  try {
    const config = await loadConfig();
    const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);

    // Экспортируем только реально существующие коллекции.
    const available = await qdrant.listCollections();
    const collections = (body.collections ?? []).filter((name) => available.includes(name));
    if (!collections.length) {
      return NextResponse.json(
        { error: t("Не выбрана ни одна существующая коллекция") },
        { status: 400 },
      );
    }

    const mode = body.destination?.mode ?? "downloads";
    const dir =
      mode === "downloads"
        ? downloadsDir()
        : (body.destination?.path ?? "").trim() ||
          (mode === "custom" ? config.exportSettings.customPath : config.exportSettings.lastPath);
    if (!dir) {
      return NextResponse.json({ error: t("Не указана папка для экспорта") }, { status: 400 });
    }
    const destinationDir = path.resolve(dir);
    await fs.mkdir(destinationDir, { recursive: true });

    const meta = await loadCollectionMeta();
    const files = await exportCollections({
      qdrant,
      collections,
      withVectors: Boolean(body.withVectors),
      destinationDir,
      embedding: meta ? { provider: meta.provider, model: meta.model } : null,
      currentCollection: config.qdrant.collection,
    });

    // Запоминаем выбор: в следующий раз окно откроется с теми же путями.
    config.exportSettings = {
      ...config.exportSettings,
      destination: mode,
      ...(mode === "custom" ? { customPath: destinationDir } : {}),
      ...(mode === "path" ? { lastPath: destinationDir } : {}),
    };
    await saveConfig(config);

    return NextResponse.json({ destinationDir, files });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
