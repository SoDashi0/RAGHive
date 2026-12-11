// =============================================================================
// app/api/history/route.ts - the indexing run journal.
// GET    -> { path, settings, entries } (path lets the UI show where the file is)
// DELETE -> clear the journal
//
// Retention limits live in the config (data/config.json) and are changed with
// the regular PUT /api/config - the config route applies them immediately.
// =============================================================================

import { NextResponse } from "next/server";
import { loadConfig } from "@/lib/config";
import { clearHistory, loadHistory } from "@/lib/history";
import { HISTORY_PATH } from "@/lib/paths";

export const dynamic = "force-dynamic";

export async function GET() {
  const [entries, config] = await Promise.all([loadHistory(), loadConfig()]);
  return NextResponse.json({
    path: HISTORY_PATH,
    settings: config.history,
    entries,
  });
}

export async function DELETE() {
  await clearHistory();
  return NextResponse.json({ cleared: true });
}
