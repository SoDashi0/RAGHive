// =============================================================================
// app/api/import/status/route.ts — состояние фонового импорта.
// GET -> { status, phase, current, stepsDone, stepsTotal, percent, filesTotal,
//          filesDone, result?, error?, startedAt, finishedAt }
//
// UI опрашивает его раз в ~1.5 секунды и рисует маленькое окно прогресса
// в правом нижнем углу (можно закрыть окно импорта и пользоваться дальше).
// =============================================================================

import { NextResponse } from "next/server";
import { getImportJob } from "@/lib/import-job";

export const dynamic = "force-dynamic";

export async function GET() {
  const job = getImportJob();
  // Честный процент: если часть файлов упала, 100% не показываем.
  const percent =
    job.stepsTotal > 0 ? Math.min(100, Math.round((job.stepsDone / job.stepsTotal) * 100)) : 0;
  return NextResponse.json({
    status: job.status,
    phase: job.phase,
    current: job.current,
    stepsDone: job.stepsDone,
    stepsTotal: job.stepsTotal,
    percent,
    filesTotal: job.filesTotal,
    filesDone: job.filesDone,
    result: job.result ?? null,
    error: job.error ?? null,
    startedAt: job.startedAt ?? null,
    finishedAt: job.finishedAt ?? null,
  });
}
