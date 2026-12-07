// =============================================================================
// app/api/import/route.ts — импорт чанков из JSON (окно ⤒ на вкладке «Индексация»).
//
// POST (multipart/form-data):
//   action:  "analyze" | "run"
//   files:   выбранные в браузере JSON-файлы (можно несколько)
//   paths:   дополнительные пути на диске (тоже можно несколько)
//   options: JSON с параметрами импорта (target/writeMode/updateManifest/vectorPolicy)
//
// analyze -> сводка по файлам + текущая модель эмбеддингов (для предупреждения);
// run     -> собственно заливка в Qdrant (векторы из файла или пересчёт).
// =============================================================================

import { NextResponse } from "next/server";
import { t } from "@/lib/i18n";
import fs from "fs/promises";
import path from "path";
import { loadConfig } from "@/lib/config";
import { getEmbedder } from "@/lib/embeddings";
import { getJob } from "@/lib/job";
import { startImportJob } from "@/lib/import-job";
import { ImportOptions, parseImport, summarize } from "@/lib/importer";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const action = String(form.get("action") ?? "analyze");
    const options = JSON.parse(String(form.get("options") ?? "{}")) as ImportOptions;
    const paths = form.getAll("paths").map(String).filter(Boolean);
    const uploads = form.getAll("files").filter((f): f is File => f instanceof File);

    // Собираем содержимое: файлы из браузера + файлы по путям с диска.
    const raws: { name: string; content: string }[] = [];
    for (const file of uploads) {
      raws.push({ name: file.name, content: await file.text() });
    }
    for (const p of paths) {
      const abs = path.resolve(p);
      raws.push({ name: abs, content: await fs.readFile(abs, "utf-8") });
    }
    if (!raws.length) {
      return NextResponse.json({ error: t("Не выбран ни один файл") }, { status: 400 });
    }

    // Разбираем всё, что получилось; ошибка одного файла не валит остальные.
    const parsed = [];
    const files = [];
    for (const raw of raws) {
      try {
        const file = parseImport(raw.name, raw.content);
        parsed.push(file);
        files.push(summarize(file));
      } catch (err) {
        files.push({
          name: raw.name,
          ok: false,
          error: (err as Error).message,
          chunks: 0,
          hasVectors: false,
        });
      }
    }

    const config = await loadConfig();
    const embedder = getEmbedder(config);

    if (action === "analyze") {
      return NextResponse.json({
        files,
        currentEmbedding: { provider: config.embedding.provider, model: embedder.model },
      });
    }

    // Импорт во время индексации не запускаем: две записи в Qdrant разом не нужны.
    if (getJob().status === "running") {
      return NextResponse.json(
        { error: t("Сейчас идёт индексация — дождись её окончания и повтори импорт.") },
        { status: 409 },
      );
    }
    if (!parsed.length) {
      return NextResponse.json({ error: t("Ни один файл не удалось разобрать") }, { status: 400 });
    }

    // Запускаем импорт в фоне: окно импорта можно закрыть, прогресс и
    // пауза/отмена живут в маленьком окне (GET /api/import/status).
    const started = startImportJob({ files: parsed, options, config });
    if (!started.started) {
      return NextResponse.json({ error: started.error }, { status: 409 });
    }
    return NextResponse.json({ started: true });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
