// =============================================================================
// app/api/import/control/route.ts - controlling the background import.
// POST { action: "pause" | "resume" | "cancel" }
//
// Pause/cancel are cooperative: the job stops between batches of chunks
// (see lib/import-job.ts). The { ok } answer says whether there was anything
// to stop.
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
