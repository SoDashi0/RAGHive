// =============================================================================
// app/api/setup/status/route.ts — проверка окружения для вкладки «Начало».
// GET -> SetupStatus (см. lib/setup.ts): список пунктов с уровнями
// critical/optional, общий флаг allCriticalOk, путь к opencode.json и лог.
// =============================================================================

import { NextResponse } from "next/server";
import { getSetupStatus } from "@/lib/setup";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getSetupStatus());
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
