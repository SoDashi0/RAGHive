// =============================================================================
// app/api/sources/scan/route.ts — «Посчитать файлы» для источника.
//
// POST { source } -> { exists, files, bytes, byExtension }
//
// Зачем: перед индексацией увидеть, что реально попадёт в базу: сколько
// файлов, на сколько мегабайт, по каким расширениям. Использует тот же обход,
// что и сама индексация (scanSource из lib/indexer.ts), поэтому цифры точные.
// =============================================================================

import { NextResponse } from "next/server";
import { t } from "@/lib/i18n";
import fs from "fs/promises";
import { scanSource } from "@/lib/indexer";
import { SourceConfig } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { source?: SourceConfig };
  const source = body.source;
  if (!source?.path) {
    return NextResponse.json({ error: t("Не передан источник") }, { status: 400 });
  }

  // Нормализуем на случай мусора из UI.
  const clean: SourceConfig = {
    id: String(source.id ?? "tmp"),
    path: String(source.path),
    kind: source.kind === "file" ? "file" : "folder",
    extensions: Array.isArray(source.extensions) ? source.extensions.map(String) : [],
    excludeDirPrefixes: Array.isArray(source.excludeDirPrefixes)
      ? source.excludeDirPrefixes.map(String)
      : [],
  };

  try {
    const stat = await fs.stat(clean.path).catch(() => null);
    if (!stat) {
      return NextResponse.json({ exists: false, files: 0, bytes: 0, byExtension: {} });
    }

    const found = await scanSource(clean);
    const byExtension: Record<string, number> = {};
    let bytes = 0;
    for (const file of found) {
      bytes += file.size;
      const ext = file.rel.includes(".")
        ? "." + file.rel.split(".").pop()!.toLowerCase()
        : t("(без расширения)");
      byExtension[ext] = (byExtension[ext] ?? 0) + 1;
    }
    return NextResponse.json({ exists: true, files: found.length, bytes, byExtension });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
