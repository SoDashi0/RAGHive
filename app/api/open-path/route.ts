// =============================================================================
// app/api/open-path/route.ts - open a path in Windows Explorer.
//
// POST { path } OR { source, relPath } -> { opened }
//   a folder -> open it;
//   a file   -> open its folder and select the file.
//
// Used by search results: found a chunk -> opened the file right away.
// The path is checked for existence; non-Windows platforms are refused.
// =============================================================================

import { NextResponse } from "next/server";
import { t } from "@/lib/i18n";
import { spawn } from "child_process";
import fs from "fs/promises";
import path from "path";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (process.platform !== "win32") {
    return NextResponse.json(
      { error: t("Открытие проводника доступно только на Windows") },
      { status: 400 },
    );
  }
  const body = (await req.json().catch(() => ({}))) as {
    path?: string;
    source?: string;
    relPath?: string;
  };
  const target = body.path
    ? String(body.path)
    : body.source && body.relPath
      ? path.join(String(body.source), String(body.relPath))
      : "";
  if (!target) return NextResponse.json({ error: t("Не указан путь") }, { status: 400 });

  const abs = path.resolve(target);
  try {
    const stat = await fs.stat(abs);
    const child = stat.isDirectory()
      ? spawn("explorer.exe", [abs], { detached: true, stdio: "ignore" })
      : // /select,<path> opens the folder and selects the file
        spawn("explorer.exe", ["/select,", abs], { detached: true, stdio: "ignore" });
    child.unref();
    return NextResponse.json({ opened: abs });
  } catch {
    return NextResponse.json({ error: `Путь не найден: ${abs}` }, { status: 404 });
  }
}
