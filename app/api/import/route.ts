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
import fs from "fs/promises";
import path from "path";
import { loadConfig } from "@/lib/config";
import { getEmbedder, resolveDim } from "@/lib/embeddings";
import { QdrantClient } from "@/lib/qdrant";
import { getJob } from "@/lib/job";
import { ImportOptions, parseImport, runImport, summarize } from "@/lib/importer";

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
      return NextResponse.json({ error: "Не выбран ни один файл" }, { status: 400 });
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
        { error: "Сейчас идёт индексация — дождись её окончания и повтори импорт." },
        { status: 409 },
      );
    }
    if (!parsed.length) {
      return NextResponse.json({ error: "Ни один файл не удалось разобрать" }, { status: 400 });
    }

    // Размерность текущего эмбеддера нужна, только если что-то будет пересчитано.
    const needsRevectorize =
      parsed.some((f) => !f.withVectors) ||
      (options.vectorPolicy === "revectorize" && parsed.some((f) => f.withVectors));
    const currentDim = needsRevectorize ? await resolveDim(embedder) : 0;

    const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);
    const result = await runImport({
      qdrant,
      embedder,
      currentDim,
      files: parsed,
      options,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
