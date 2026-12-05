// =============================================================================
// app/api/history/route.ts — журнал прогонов индексации.
// GET    -> { path, settings, entries } (path — чтобы UI показал, где лежит файл)
// DELETE -> очистить журнал
//
// Лимиты хранения живут в конфиге (data/config.json) и меняются обычным
// PUT /api/config — после сохранения роут конфига сразу применяет их к журналу.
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
