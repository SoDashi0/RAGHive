// =============================================================================
// app/api/version/route.ts — версия приложения (для плашки в левом нижнем углу).
// GET -> { version }
// =============================================================================

import { NextResponse } from "next/server";
import { currentVersion } from "@/lib/update";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ version: await currentVersion() });
}
