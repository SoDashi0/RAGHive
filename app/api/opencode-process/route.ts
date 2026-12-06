// =============================================================================
// app/api/opencode-process/route.ts — запущен ли opencode (диагностика).
// GET -> { running, processes: [{ pid, name, path? }] }
//
// Используется для проверки перед индексацией: сам /api/index при открытом
// opencode отвечает 409 и просит решить — закрыть его или продолжить.
// =============================================================================

import { NextResponse } from "next/server";
import { findOpenCodeProcesses } from "@/lib/opencode-process";

export const dynamic = "force-dynamic";

export async function GET() {
  const processes = await findOpenCodeProcesses();
  return NextResponse.json({ running: processes.length > 0, processes });
}
