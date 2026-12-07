// =============================================================================
// app/api/setup/status/route.ts — проверка окружения для вкладки «Начало».
// GET -> SetupStatus (см. lib/setup.ts): список пунктов с уровнями
// critical/optional, общий флаг allCriticalOk, путь к opencode.json и лог.
// =============================================================================

import { NextResponse } from "next/server";
import { getSetupStatus } from "@/lib/setup";
import { loadConfig } from "@/lib/config";
import { setLang } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // Язык для серверных сообщений (детали проверок и т.п.).
    setLang((await loadConfig()).language);
    return NextResponse.json(await getSetupStatus());
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
