// =============================================================================
// app/api/setup/status/route.ts - environment check for the Start tab.
// GET -> SetupStatus (see lib/setup.ts): a list of items with critical/optional
// levels, the allCriticalOk flag, the opencode.json path and the log.
// =============================================================================

import { NextResponse } from "next/server";
import { getSetupStatus } from "@/lib/setup";
import { loadConfig } from "@/lib/config";
import { setLang } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // Language for server messages (check details etc.).
    setLang((await loadConfig()).language);
    return NextResponse.json(await getSetupStatus());
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
