// =============================================================================
// lib/indexer.ts — сердце проекта: конвейер индексации.
//
//   папки-источники -> обход файлов -> чанкование -> эмбеддинги -> upsert в Qdrant
//                                    \-> манифест (что и когда проиндексировано)
//
// Почему он здесь, а не в API-роуте: роут только запускает задачу (lib/job.ts),
// а вся логика — в этой чистой функции. Так её можно тестировать и
// довайбкодить отдельно от HTTP-обвязки.
// =============================================================================

import { promises as fs } from "fs";
import { registerCollection } from "./collection-registry";
import { t } from "./i18n";
import path from "path";
import { AppConfig, Chunk, FoundFile, IndexReport } from "./types";
import { getEmbedder, embedInBatches, resolveDim } from "./embeddings";
import { QdrantClient, QdrantPoint } from "./qdrant";
import {
  loadManifest,
  saveManifest,
  hashBuffer,
  resetManifest,
} from "./manifest";
import {
  loadCollectionMeta,
  saveCollectionMeta,
} from "./collection-meta";
import { parseFileToText, makeChunks, MAX_FILE_BYTES } from "./chunker";
import { deleteCleanupTargets } from "./opencode-cleanup";

/** Лимит размера батча эмбеддингов. 32 — безопасно и для Ollama, и для API. */
const EMBED_BATCH = 32;

/** Колбэки для UI: фаза, прогресс, лог. */
export interface IndexCallbacks {
  onPhase: (phase: string) => void;
  onProgress: (info: { filesDone: number; filesTotal: number; current: string }) => void;
  onLog: (line: string) => void;
  isCancelled: () => boolean;
}

/** Рекурсивный обход папки-источника с фильтрами (аналог rglob("*") в convert.py). */
export async function scanSource(source: AppConfig["sources"][number]): Promise<FoundFile[]> {
  const found: FoundFile[] = [];
  const exts = new Set(source.extensions.map((e) => e.toLowerCase()));

  // Источник-файл: берём ровно его, без фильтров расширений и исключений
  // (пользователь выбрал его явно).
  try {
    const stat = await fs.stat(source.path);
    if (stat.isFile()) {
      return stat.size > MAX_FILE_BYTES
        ? []
        : [{ abs: source.path, rel: path.basename(source.path), size: stat.size }];
    }
  } catch {
    return []; // файла/папки нет — тихо ничего не индексируем
  }

  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      // Нет доступа или папка исчезла — не роняем весь обход, просто пишем в лог.
      return;
    }
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(abs);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!exts.has(ext)) continue;
      try {
        const stat = await fs.stat(abs);
        if (stat.size > MAX_FILE_BYTES) continue;
        found.push({
          abs,
          rel: path.relative(source.path, abs).replace(/\\/g, "/"),
          size: stat.size,
        });
      } catch {
        continue;
      }
    }
  }

  await walk(source.path);
  return found.filter((file) => {
    // Исключаем по префиксам ЛЮБОЙ части пути,
    // чтобы служебные папки не попали в базу, даже если лежат глубоко.
    const parts = file.rel.split("/");
    return !parts.some((part) =>
      source.excludeDirPrefixes.some((prefix) => part.toLowerCase().startsWith(prefix)),
    );
  });
}

/** Что запускать: обычная индексация или полная пересборка (+ чистка кэша opencode). */
export interface IndexOptions {
  fullRebuild: boolean;
  /** Удалить .opencode\wiki и rag_db (имеет смысл только вместе с fullRebuild). */
  cleanOpenCode: boolean;
  /** Кто запустил: вручную из UI, вотчер изменений или расписание (пишется в журнал). */
  trigger?: "manual" | "auto" | "schedule";
  /**
   * Пути exe opencode, которые нужно открыть снова после завершения задачи
   * (заполняется, если пользователь разрешил закрыть его перед индексацией).
   */
  reopenOpenCode?: string[];
}

/** Главная функция индексации. Бросает понятные ошибки — их увидит UI. */
export async function runIndexing(
  config: AppConfig,
  options: IndexOptions,
  cb: IndexCallbacks,
): Promise<IndexReport> {
  const startedAt = Date.now();
  const { fullRebuild } = options;
  const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);

  // --- Шаг 1. Эмбеддер и размерность -------------------------------------
  cb.onPhase(t("Проверка эмбеддера"));
  const embedder = getEmbedder(config);
  cb.onLog(t("Эмбеддер: {provider} / {model}", { provider: embedder.providerId, model: embedder.model }));
  let dim: number;
  try {
    dim = await resolveDim(embedder);
    cb.onLog(t("Размерность векторов: {dim}", { dim }));
  } catch (err) {
    throw new Error(
      t("Эмбеддер недоступен: {error}.", { error: (err as Error).message }) + " " +
        (config.embedding.provider === "ollama"
          ? "Проверь, что Ollama запущена и модель скачана (ollama list)."
          : "Проверь baseUrl и API-ключ на вкладке «Эмбеддер»."),
    );
  }

  // --- Шаг 2. Коллекция Qdrant и «отпечаток» модели ----------------------
  cb.onPhase(t("Проверка Qdrant"));
  const ping = await qdrant.ping();
  if (!ping) {
    throw new Error(
      t("Qdrant не отвечает на {url}. Подними контейнер: docker start qdrant", { url: config.qdrant.url }),
    );
  }
  cb.onLog(t("Qdrant {version} отвечает", { version: ping.version }));

  const info = await qdrant.collectionInfo(config.qdrant.collection);
  if (!info.exists) {
    cb.onLog(t("Коллекции «{name}» нет — создаю под dim={dim}", { name: config.qdrant.collection, dim }));
    await qdrant.createCollection(config.qdrant.collection, dim);
    await registerCollection(config.qdrant.collection, "index");
  } else if (info.dim !== dim) {
    // Это бывший «fingerprint mismatch» — теперь честное сообщение вместо загадки.
    throw new Error(
      t("Коллекция «{name}» создана под dim={have}, а выбранный эмбеддер даёт dim={wanted}.", { name: config.qdrant.collection, have: info.dim ?? "?", wanted: dim }) + " " +
        t("Сменишь модель — коллекцию нужно пересоздать (кнопка в «Настройках»): векторы разных моделей несовместимы."),
    );
  } else {
    cb.onLog(t("Коллекция «{name}»: {count} точек, dim={dim}", { name: config.qdrant.collection, count: info.pointsCount ?? 0, dim }));
  }

  let manifest = await loadManifest();
  const meta = await loadCollectionMeta();
  /** Итог чистки кэша OpenCodeRAG (null = не запускалась). */
  let cleanup: IndexReport["opencodeCleanup"] = null;

  if (fullRebuild) {
    cb.onPhase(t("Полная пересборка"));
    cb.onLog(t("Полная пересборка: удаляю все точки коллекции…"));
    await qdrant.deleteAllPoints(config.qdrant.collection);
    manifest = await resetManifest();
    cb.onLog(t("Старые точки и манифест очищены"));

    // Чистка кэша OpenCodeRAG: wiki/rag_db живут отдельно от Qdrant, поэтому
    // без неё модель в opencode может отвечать по «фантомным» знаниям.
    if (options.cleanOpenCode) {
      if (config.opencodeCleanup.enabled) {
        cb.onPhase(t("Чистка кэша OpenCodeRAG"));
        cb.onLog(t("Удаляю кэш OpenCodeRAG (wiki/rag_db), чтобы не осталось фантомных знаний…"));
        const result = await deleteCleanupTargets(config.opencodeCleanup.paths);
        for (const p of result.removed) cb.onLog(t("- кэш удалён: {path}", { path: p }));
        for (const p of result.absent) cb.onLog(t("· кэш уже отсутствует: {path}", { path: p }));
        for (const f of result.failed) cb.onLog(t("! не удалось удалить {path}: {error}", { path: f.path, error: f.message }));
        cleanup = result;
      } else {
        cb.onLog(t("Чистка кэша OpenCodeRAG отключена в настройках — пропускаю"));
      }
    }
  }

  // Сохраняем отпечаток модели в мета-файл: провайдер+модель+dim.
  await saveCollectionMeta({
    provider: embedder.providerId as never,
    model: embedder.model,
    dim,
    createdAt: meta?.createdAt ?? new Date().toISOString(),
    lastFullRebuild: fullRebuild ? new Date().toISOString() : meta?.lastFullRebuild,
  });

  // --- Шаг 3. Обход источников ------------------------------------------
  cb.onPhase(t("Обход папок"));
  const allFiles: { source: string; file: FoundFile }[] = [];
  for (const source of config.sources) {
    const files = await scanSource(source);
    cb.onLog(t("Источник {path}: найдено {n} файлов", { path: source.path, n: files.length }));
    for (const file of files) allFiles.push({ source: source.path, file });
  }

  // Файлы, исчезнувшие с диска: были в манифесте, но не найдены сейчас.
  const currentAbs = new Set(allFiles.map((f) => f.file.abs));
  const deletedFiles = Object.keys(manifest.files).filter(
    (abs) => !currentAbs.has(abs) && config.sources.some((s) => abs.startsWith(s.path)),
  );

  const report: IndexReport = {
    filesTotal: allFiles.length,
    filesSkipped: 0,
    filesUpdated: 0,
    filesDeleted: 0,
    chunksAdded: 0,
    errors: [],
    durationMs: 0,
    fullRebuild,
    opencodeCleanup: cleanup,
  };

  // --- Шаг 4. Обработка файлов ------------------------------------------
  cb.onPhase(t("Индексация"));
  let done = 0;
  for (const { source, file } of allFiles) {
    if (cb.isCancelled()) {
      cb.onLog(t("Остановлено пользователем — прогресс сохранён"));
      break;
    }
    cb.onProgress({ filesDone: done, filesTotal: allFiles.length, current: file.rel });

    try {
      const raw = await fs.readFile(file.abs);
      const hash = hashBuffer(raw);

      // Инкрементальность в действии: содержимое не менялось — пропускаем.
      const prev = manifest.files[file.abs];
      if (!fullRebuild && prev && prev.hash === hash) {
        report.filesSkipped++;
        done++;
        continue;
      }

      // Файл изменился: сначала вычищаем его старые куски из Qdrant.
      if (prev?.ids?.length) {
        await qdrant.deletePointsByIds(config.qdrant.collection, prev.ids);
      }

      const text = await parseFileToText(file.abs);
      if (!text.trim()) {
        cb.onLog(t("· {file}: пустой текст, пропущен", { file: file.rel }));
        manifest.files[file.abs] = {
          hash,
          ids: [],
          chunks: 0,
          indexedAt: new Date().toISOString(),
        };
        done++;
        continue;
      }

      const isMarkdown = file.abs.toLowerCase().endsWith(".md");
      const chunks: Chunk[] = makeChunks(
        file.rel,
        text,
        config.chunking.size,
        config.chunking.overlap,
        isMarkdown,
      );

      // Эмбеддинги батчами, чтобы UI видел прогресс внутри крупного файла.
      const vectors = await embedInBatches(
        embedder,
        chunks.map((c) => c.text),
        EMBED_BATCH,
        (doneB, totalB) => {
          cb.onProgress({
            filesDone: done,
            filesTotal: allFiles.length,
            current: t("{file} ({done}/{total} кусков)", { file: file.rel, done: doneB, total: totalB }),
          });
        },
      );

      const now = new Date().toISOString();
      const points: QdrantPoint[] = chunks.map((chunk, i) => ({
        id: chunk.uuid,
        vector: vectors[i],
        payload: {
          // Payload читают поиск и UI. "source" = корень источника (для фильтров),
          // "rel_path" = путь внутри источника (человекочитаемый).
          text: chunk.text,
          source,
          rel_path: file.rel,
          chunk_index: chunk.index,
          file_hash: hash,
          indexed_at: now,
        },
      }));
      await qdrant.upsertPoints(config.qdrant.collection, points);

      manifest.files[file.abs] = {
        hash,
        ids: chunks.map((c) => c.uuid),
        chunks: chunks.length,
        indexedAt: now,
      };
      report.filesUpdated++;
      report.chunksAdded += chunks.length;
      cb.onLog(t("+ {file}: {n} кусков", { file: file.rel, n: chunks.length }));
      done++;
    } catch (err) {
      // Один битый файл не роняет индексацию — пишем в отчёт и идём дальше.
      const message = (err as Error).message;
      report.errors.push({ file: file.rel, message });
      cb.onLog(`! ${file.rel}: ${message}`);
      done++;
    }
  }

  // --- Шаг 5. Удаление исчезнувших файлов -------------------------------
  cb.onPhase(t("Очистка удалённых"));
  for (const abs of deletedFiles) {
    try {
      const entry = manifest.files[abs];
      if (entry?.ids?.length) {
        await qdrant.deletePointsByIds(config.qdrant.collection, entry.ids);
      }
      delete manifest.files[abs];
      report.filesDeleted++;
      cb.onLog(t("- {path}: удалён из базы", { path: abs }));
    } catch (err) {
      report.errors.push({ file: abs, message: (err as Error).message });
    }
  }

  // --- Шаг 6. Сохраняем манифест и отдаём отчёт -------------------------
  cb.onPhase(t("Сохранение"));
  await saveManifest(manifest);
  report.durationMs = Date.now() - startedAt;
  cb.onPhase(t("Готово"));
  cb.onLog(
    t("Готово за {sec}с: обновлено {updated}, пропущено {skipped}, удалено {deleted}, кусков залито {chunks}", { sec: (report.durationMs / 1000).toFixed(1), updated: report.filesUpdated, skipped: report.filesSkipped, deleted: report.filesDeleted, chunks: report.chunksAdded }) +
      "",
  );
  return report;
}
