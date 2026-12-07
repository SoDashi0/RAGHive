// =============================================================================
// app/api/import/control/route.ts — управление фоновым импортом.
// POST { action: "pause" | "resume" | "cancel" }
//
// Пауза/отмена кооперативные: задача встаёт между пачками кусков
// (см. lib/import-job.ts). Ответ { ok } говорит, было ли что останавливать.
// =============================================================================

import { NextResponse } from "next/server";
import { t } from "@/lib/i18n";
import { cancelImportJob, setImportPaused } from "@/lib/import-job";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const { action } = (await req.json().catch(() => ({}))) as { action?: string };
  switch (action) {
    case "pause":
      return NextResponse.json({ ok: setImportPaused(true) });
    case "resume":
      return NextResponse.json({ ok: setImportPaused(false) });
    case "cancel":
      return NextResponse.json({ ok: cancelImportJob() });
    default:
      return NextResponse.json({ error: t("Неизвестное действие") }, { status: 400 });
  }
}
