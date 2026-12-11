// =============================================================================
// app/api/update/check/route.ts - checking for updates from GitHub.
// GET -> UpdateInfo (see lib/update.ts): version, behind/ahead, can update.
// Performs a git fetch - so internet (or a local remote) is required.
// =============================================================================

import { NextResponse } from "next/server";
import { checkUpdate } from "@/lib/update";
import { loadConfig } from "@/lib/config";
import { setLang } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export async function GET() {
  setLang((await loadConfig()).language);
  return NextResponse.json(await checkUpdate());
}
