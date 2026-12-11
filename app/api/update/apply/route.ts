// =============================================================================
// app/api/update/apply/route.ts - the update action: git pull --ff-only
// (+ npm install if dependencies changed). Works only on a clean tree.
// POST -> { updated, message, needsRestart }
// =============================================================================

import { NextResponse } from "next/server";
import { applyUpdate } from "@/lib/update";

export const dynamic = "force-dynamic";

export async function POST() {
  return NextResponse.json(await applyUpdate());
}
