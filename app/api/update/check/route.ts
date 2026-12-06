// =============================================================================
// app/api/update/check/route.ts — проверка обновлений из GitHub.
// GET -> UpdateInfo (см. lib/update.ts): версия, позади/впереди, можно ли обновить.
// Делает git fetch — то есть нужен интернет (или локальный remote).
// =============================================================================

import { NextResponse } from "next/server";
import { checkUpdate } from "@/lib/update";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(await checkUpdate());
}
