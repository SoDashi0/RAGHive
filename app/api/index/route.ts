// =============================================================================
// app/api/index/route.ts - starting indexing (POST).
// Indexing runs in the background: this returns immediately, progress is at /api/index/status.
// =============================================================================

import { NextResponse } from "next/server";
import { loadConfig } from "@/lib/config";
import { startIndexJob } from "@/lib/job";
import { closeOpenCode, findOpenCodeProcesses } from "@/lib/opencode-process";
import { setLang, t } from "@/lib/i18n";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    fullRebuild?: boolean;
    cleanOpenCode?: boolean;
    /** What to do with running opencode: "close" (close and reopen after) or "ignore". */
    openCodeAction?: "close" | "ignore";
  };
  const config = await loadConfig();
  // The language is needed for server messages (same dictionary as the client).
  setLang(config.language);

  if (!config.sources.length) {
    return NextResponse.json(
      { error: t("Не выбрана ни одна папка. Добавь источник на вкладке «Источники».") },
      { status: 400 },
    );
  }

  const fullRebuild = Boolean(body.fullRebuild);
  // opencode cache cleanup only makes sense on a full rebuild.
  const cleanOpenCode = fullRebuild && Boolean(body.cleanOpenCode);

  // --- is opencode running? ---
  // It keeps cache/wiki files open, so before a manual run we offer to close it.
  // Without the user's answer (openCodeAction) the job is not started.
  const running = await findOpenCodeProcesses();
  const openCodeAction = body.openCodeAction;
  let reopenOpenCode: string[] = [];
  if (running.length > 0 && !openCodeAction) {
    return NextResponse.json(
      {
        error: t("opencode запущен — закрой его перед индексацией или разреши закрыть."),
        openCode: {
          running: true,
          processes: running.map((p) => ({ pid: p.pid, name: p.name })),
        },
      },
      { status: 409 },
    );
  }
  if (running.length > 0 && openCodeAction === "close") {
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
    // Remember what to reopen (unique exe paths).
    reopenOpenCode = [...new Set(running.map((p) => p.path).filter((p): p is string => Boolean(p)))];
  }

  const result = startIndexJob(config, { fullRebuild, cleanOpenCode, reopenOpenCode });
  if (!result.started) {
    return NextResponse.json({ error: result.error }, { status: 409 });
  }
  return NextResponse.json({
    started: true,
    fullRebuild,
    cleanOpenCode,
    openCodeClosed: reopenOpenCode.length > 0,
  });
}
