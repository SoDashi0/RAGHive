// =============================================================================
// app/api/opencode-process/route.ts - is opencode running (diagnostics).
// GET -> { running, processes: [{ pid, name, path? }] }
//
// Used for the pre-indexing check: /api/index answers 409 when opencode is
// open and asks whether to close it or continue.
// =============================================================================

import { NextResponse } from "next/server";
import { closeOpenCode, findOpenCodeProcesses, focusOpenCode, launchOpenCode } from "@/lib/opencode-process";
import { t } from "@/lib/i18n";
import path from "path";

export const dynamic = "force-dynamic";

export async function GET() {
  const processes = await findOpenCodeProcesses();
  return NextResponse.json({ running: processes.length > 0, processes });
}

/**
 * POST { action: "open" | "focus" | "restart" }
 *   open    - launch opencode if it is closed;
 *   focus   - bring its window to the front if it is running;
 *   restart - close everything and launch it again (to apply settings).
 */
export async function POST(req: Request) {
  const { action } = (await req.json().catch(() => ({}))) as { action?: string };

  if (action === "open") {
    const running = await findOpenCodeProcesses();
    if (running.length) return NextResponse.json({ message: t("opencode уже запущен") });
    const exe = path.join(
      process.env.LOCALAPPDATA ?? "",
      "Programs",
      "ai.opencode.desktop",
      "OpenCode.exe",
    );
    const { opened } = await launchOpenCode([exe]);
    if (!opened.length) {
      return NextResponse.json({ error: t("OpenCode.exe не найден — установи opencode") }, { status: 404 });
    }
    return NextResponse.json({ message: t("opencode открыт") });
  }

  if (action === "focus") {
    const focused = await focusOpenCode();
    return focused
      ? NextResponse.json({ message: t("opencode выведен поверх окон") })
      : NextResponse.json(
          { error: t("Не удалось вывести opencode: он не запущен или окно не найдено") },
          { status: 409 },
        );
  }

  // Restart: close all processes and launch again (to apply settings).
  if (action === "restart") {
    const running = await findOpenCodeProcesses();
    const exePaths = [
      ...new Set(running.map((p) => p.path).filter((p): p is string => Boolean(p))),
    ];
    if (running.length > 0) {
      const closed = await closeOpenCode(running);
      if (closed.failed.length > 0) {
        return NextResponse.json(
          {
            error:
              t("Не удалось закрыть opencode: ") +
              closed.failed.map((f) => `${f.pid}: ${f.message}`).join("; "),
          },
          { status: 500 },
        );
      }
    }
    const { opened } = await launchOpenCode(
      exePaths.length
        ? exePaths
        : [
            path.join(
              process.env.LOCALAPPDATA ?? "",
              "Programs",
              "ai.opencode.desktop",
              "OpenCode.exe",
            ),
          ],
    );
    if (!opened.length) {
      return NextResponse.json({ error: t("OpenCode.exe не найден") }, { status: 404 });
    }
    return NextResponse.json({ message: t("opencode перезапущен") });
  }

  return NextResponse.json({ error: t("action должен быть open или focus") }, { status: 400 });
}
