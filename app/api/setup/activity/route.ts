// =============================================================================
// app/api/setup/activity/route.ts - install progress for the Start tab.
//
// GET -> { activities: SetupActivity[] }
//   id:     which block it belongs to (docker | ollama);
//   kind:   "model"     - an Ollama model is downloading (ollama pull log);
//           "installer" - a Docker/Ollama installer is downloading (curl log).
//   percent, detail, done.
//
// A lightweight route: it only reads log tails, so the UI can poll it every
// 2 seconds without triggering the heavy environment checks.
// =============================================================================

import { NextResponse } from "next/server";
import { getSetupActivities } from "@/lib/setup";
import { loadConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // loadConfig also sets the language for server messages.
    await loadConfig();
    return NextResponse.json({ activities: await getSetupActivities() });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
