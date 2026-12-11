// =============================================================================
// app/api/auto-index/route.ts - auto-indexing status for the UI.
// GET -> { mode, running, watchedPaths, pendingChanges, debounceMs,
//          intervalMs, nextRunAt, lastTriggeredAt, error }
//
// The watcher itself lives in lib/watcher.ts (started from instrumentation.ts),
// while on/off and the pause are changed through the regular PUT /api/config.
// =============================================================================

import { NextResponse } from "next/server";
import { getAutoIndexStatus } from "@/lib/watcher";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(getAutoIndexStatus());
}
