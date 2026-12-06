// =============================================================================
// app/api/opencode-process/route.ts — запущен ли opencode (диагностика).
// GET -> { running, processes: [{ pid, name, path? }] }
//
// Используется для проверки перед индексацией: сам /api/index при открытом
// opencode отвечает 409 и просит решить — закрыть его или продолжить.
// =============================================================================

import { NextResponse } from "next/server";
import { findOpenCodeProcesses, focusOpenCode, launchOpenCode } from "@/lib/opencode-process";
import path from "path";

export const dynamic = "force-dynamic";

export async function GET() {
  const processes = await findOpenCodeProcesses();
  return NextResponse.json({ running: processes.length > 0, processes });
}

/**
 * POST { action: "open" | "focus" }
 *   open  — запустить opencode, если он закрыт;
 *   focus — вывести окно на передний план, если запущен.
 */
export async function POST(req: Request) {
  const { action } = (await req.json().catch(() => ({}))) as { action?: string };

  if (action === "open") {
    const running = await findOpenCodeProcesses();
    if (running.length) return NextResponse.json({ message: "opencode уже запущен" });
    const exe = path.join(
      process.env.LOCALAPPDATA ?? "",
      "Programs",
      "ai.opencode.desktop",
      "OpenCode.exe",
    );
    const { opened } = await launchOpenCode([exe]);
    if (!opened.length) {
      return NextResponse.json({ error: "OpenCode.exe не найден — установи opencode" }, { status: 404 });
    }
    return NextResponse.json({ message: "opencode открыт" });
  }

  if (action === "focus") {
    const focused = await focusOpenCode();
    return focused
      ? NextResponse.json({ message: "opencode выведен поверх окон" })
      : NextResponse.json(
          { error: "Не удалось вывести opencode: он не запущен или окно не найдено" },
          { status: 409 },
        );
  }

  return NextResponse.json({ error: "action должен быть open или focus" }, { status: 400 });
}
