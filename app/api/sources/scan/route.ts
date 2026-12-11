// =============================================================================
// app/api/sources/scan/route.ts - "Count files" for a source.
//
// POST { source } -> { exists, files, bytes, byExtension }
//
// Before indexing, show what will really reach the base: how many files,
// how many megabytes, which extensions. It uses the same walk as indexing
// itself (scanSource from lib/indexer.ts), so the numbers are exact.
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

  // Normalize in case the UI sent junk.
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
