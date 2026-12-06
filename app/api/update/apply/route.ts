// =============================================================================
// app/api/update/apply/route.ts — «Обновить RAGHive»: git pull --ff-only
// (+ npm install, если менялись зависимости). Работает только на чистом дереве.
// POST -> { updated, message, needsRestart }
// =============================================================================

import { NextResponse } from "next/server";
import { applyUpdate } from "@/lib/update";

export const dynamic = "force-dynamic";

export async function POST() {
  return NextResponse.json(await applyUpdate());
}
