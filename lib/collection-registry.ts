// =============================================================================
// lib/collection-registry.ts — какие коллекции создала НАША консоль.
//
// Зачем: удалять коллекции из Qdrant можно только «свои» — созданные RAGHive
// или импортированные через неё. Для новых коллекций ведём реестр
// data/collections.json; для старых определяем ПРИБЛИЗИТЕЛЬНО по структуре
// payload (см. app/api/collections/route.ts).
//
// Доступ ИИ к коллекциям (включить/выключить) хранится отдельно, в конфиге.
// =============================================================================

import { promises as fs } from "fs";
import path from "path";
import { DATA_DIR } from "./paths";

export interface CollectionRecord {
  name: string;
  /** Кто создал: индексация, импорт или пересоздание из «Настроек». */
  createdBy: "index" | "import" | "recreate";
  createdAt: string;
}

const REGISTRY_PATH = path.join(DATA_DIR, "collections.json");

/** Прочитать реестр (битый/отсутствующий файл = пусто). */
export async function loadRegistry(): Promise<CollectionRecord[]> {
  try {
    const parsed = JSON.parse(await fs.readFile(REGISTRY_PATH, "utf-8"));
    return Array.isArray(parsed?.collections) ? (parsed.collections as CollectionRecord[]) : [];
  } catch {
    return [];
  }
}

/** Запомнить коллекцию, созданную нашей консолью (тихо, если не вышло). */
export async function registerCollection(
  name: string,
  createdBy: CollectionRecord["createdBy"],
): Promise<void> {
  try {
    const records = await loadRegistry();
    if (records.some((r) => r.name === name)) return;
    records.push({ name, createdBy, createdAt: new Date().toISOString() });
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = REGISTRY_PATH + ".tmp";
    await fs.writeFile(tmp, JSON.stringify({ collections: records }, null, 2), "utf-8");
    await fs.rename(tmp, REGISTRY_PATH);
  } catch {
    // Реестр не критичен: коллекция просто не получит кнопку удаления.
  }
}

/** Убрать запись из реестра при удалении коллекции. */
export async function unregisterCollection(name: string): Promise<void> {
  try {
    const records = (await loadRegistry()).filter((r) => r.name !== name);
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmp = REGISTRY_PATH + ".tmp";
    await fs.writeFile(tmp, JSON.stringify({ collections: records }, null, 2), "utf-8");
    await fs.rename(tmp, REGISTRY_PATH);
  } catch {
    // не критично
  }
}
