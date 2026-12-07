// =============================================================================
// app/api/config/backup/route.ts — сохранение копии настроек.
// GET  -> статус авто-бэкапа (intervalMs, nextRunAt, lastFile, error)
// POST { path } -> сохранить копию настроек в папку прямо сейчас
// =============================================================================

import { NextResponse } from "next/server";
import { t } from "@/lib/i18n";
import { getSettingsBackupStatus, saveSettingsBackup } from "@/lib/settings-backup";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(getSettingsBackupStatus());
}

export async function POST(req: Request) {
  const { path: dir } = (await req.json().catch(() => ({}))) as { path?: string };
  if (!dir?.trim()) {
    return NextResponse.json({ error: t("Не указана папка для копии") }, { status: 400 });
  }
  try {
    return NextResponse.json({ file: await saveSettingsBackup(dir.trim()) });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
