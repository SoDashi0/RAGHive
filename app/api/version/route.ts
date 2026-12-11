// =============================================================================
// app/api/version/route.ts - the application version (for the badge in the menu).
// GET -> { version }
// =============================================================================

import { NextResponse } from "next/server";
import { currentVersion } from "@/lib/update";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ version: await currentVersion() });
}
