// =============================================================================
// app/api/index/status/route.ts - progress polling for indexing (GET).
// The UI calls this route every 1.5 seconds while a job is running.
// =============================================================================

import { NextResponse } from "next/server";
import { getJob } from "@/lib/job";

export const dynamic = "force-dynamic";

export async function GET() {
  const job = getJob();
  return NextResponse.json({
    status: job.status,
    phase: job.phase,
    current: job.current,
    filesDone: job.filesDone,
    filesTotal: job.filesTotal,
    chunksIndexed: job.chunksIndexed,
    log: job.log.slice(-120), // the last log lines for the UI terminal
    report: job.report ?? null,
    error: job.error ?? null,
    startedAt: job.startedAt ?? null,
    finishedAt: job.finishedAt ?? null,
  });
}
