// =============================================================================
// app/api/opencode-cleanup/route.ts - what is inside the OpenCodeRAG cache folders.
// GET -> { enabled, targets: [{ path, exists, files, bytes, error? }] }
//
// Used by the warning on the Indexing tab: before deleting, it shows honestly
// which folders and how many files/megabytes they hold. The deletion itself is
// started by POST /api/index { fullRebuild: true, cleanOpenCode: true }.
// =============================================================================

import { NextResponse } from "next/server";
import { loadConfig } from "@/lib/config";
import { inspectCleanupTargets } from "@/lib/opencode-cleanup";

export const dynamic = "force-dynamic";

export async function GET() {
  const config = await loadConfig();
  const targets = await inspectCleanupTargets(config.opencodeCleanup.paths);
  return NextResponse.json({
    enabled: config.opencodeCleanup.enabled,
    targets,
  });
}
