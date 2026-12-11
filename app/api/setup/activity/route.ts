// =============================================================================
// app/api/setup/activity/route.ts — прогресс установки для вкладки «Начало».
//
// GET -> { activity: SetupActivity | null }
//   kind: "model"     — скачивается модель Ollama (лог ollama pull);
//         "installer" — скачивается установщик Docker/Ollama (лог curl).
//   percent, detail, done.
//
// Лёгкий роут: читает только хвосты логов, поэтому UI может опрашивать
// его каждые 2 секунды, не дёргая тяжёлые проверки окружения.
// =============================================================================

import { NextResponse } from "next/server";
import { getSetupActivities } from "@/lib/setup";
import { loadConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // loadConfig заодно выставляет язык для серверных сообщений.
    await loadConfig();
    return NextResponse.json({ activities: await getSetupActivities() });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
