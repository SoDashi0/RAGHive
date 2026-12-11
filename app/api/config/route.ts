// =============================================================================
// app/api/config/route.ts - reading and saving the configuration.
// GET  -> masked config (the API key never leaves the server)
// PUT  -> merge the incoming patch; apiKeyUpdate undefined = keep the key
// =============================================================================

import { NextResponse } from "next/server";
import { loadConfig, saveConfig, mergeConfig, maskConfig } from "@/lib/config";
import { syncAutoIndex } from "@/lib/watcher";
import { pruneHistory } from "@/lib/history";
import { syncSettingsBackup } from "@/lib/settings-backup";

export const dynamic = "force-dynamic";

export async function GET() {
  const config = await loadConfig();
  return NextResponse.json(maskConfig(config));
}

export async function PUT(req: Request) {
  const patch = await req.json();
  const current = await loadConfig();
  const next = mergeConfig(current, patch);
  await saveConfig(next);
  // Restart the watcher for the new config (on/off, other folders, pause).
  await syncAutoIndex(next);
  // The settings auto-backup timer also depends on the config.
  await syncSettingsBackup(next);
  // Journal limits may have shrunk - prune the history right away.
  await pruneHistory(next.history);
  return NextResponse.json(maskConfig(next));
}
