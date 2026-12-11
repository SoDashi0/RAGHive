// =============================================================================
// app/api/index/cancel/route.ts - soft stop of indexing (POST).
// The flag is checked between files: the current file finishes, then it stops.
// Progress is not lost (the manifest is saved after the last file).
// =============================================================================

import { NextResponse } from "next/server";
import { cancelJob } from "@/lib/job";

export const dynamic = "force-dynamic";

export async function POST() {
  const ok = cancelJob();
  return NextResponse.json({ cancelled: ok });
}
