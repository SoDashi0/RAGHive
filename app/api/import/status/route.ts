// =============================================================================
// app/api/import/status/route.ts - state of the background import.
// GET -> { status, phase, current, stepsDone, stepsTotal, percent, filesTotal,
//          filesDone, result?, error?, startedAt, finishedAt }
//
// The UI polls it every ~1.5 seconds and draws a small progress window in the
// bottom-right corner (the import dialog can be closed and work continued).
// =============================================================================

import { NextResponse } from "next/server";
import { getImportJob } from "@/lib/import-job";

export const dynamic = "force-dynamic";

export async function GET() {
  const job = getImportJob();
  // Honest percentage: never 100% if some files failed.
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
