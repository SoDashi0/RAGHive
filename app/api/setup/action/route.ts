// =============================================================================
// app/api/setup/action/route.ts - "do it for me" for the Start tab.
// POST { action, model?, configPath?, restart? }
//   docker-install | docker-start | qdrant-start | ollama-install |
//   ollama-pull | mcp-write | opencode-open
// Returns { message } or { error }.
// =============================================================================

import { NextResponse } from "next/server";
import { runSetupAction } from "@/lib/setup";
import { loadConfig } from "@/lib/config";
import { setLang } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    action?: string;
    model?: string;
    configPath?: string;
    restart?: boolean;
  };
  try {
    setLang((await loadConfig()).language);
    return NextResponse.json(await runSetupAction(body));
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
