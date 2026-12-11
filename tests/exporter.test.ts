// Export tests: file version numbering and the exported content.
import { describe, expect, it } from "vitest";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { exportCollections, nextExportPath } from "../lib/exporter";

async function tmpDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "raghive-export-"));
}

describe("nextExportPath", () => {
  it("продолжает нумерацию и не перезаписывает прошлые выгрузки", async () => {
    const dir = await tmpDir();
    await fs.writeFile(path.join(dir, "col_exp_1.json"), "{}");
    await fs.writeFile(path.join(dir, "col_exp_3.json"), "{}");
    expect(await nextExportPath(dir, "col")).toBe(path.join(dir, "col_exp_4.json"));
  });

  it("другая коллекция начинает с 1", async () => {
    const dir = await tmpDir();
    expect(await nextExportPath(dir, "other")).toBe(path.join(dir, "other_exp_1.json"));
  });
});

/** Fake Qdrant: returns one batch of points. */
const fakeQdrant = {
  scrollAll: async (
    _name: string,
    withVector: boolean,
    cb: (points: unknown[]) => Promise<void> | void,
  ) => {
    await cb([
      {
        id: "11111111-1111-1111-1111-111111111111",
        payload: { text: "первый", source: "s", rel_path: "a.txt", chunk_index: 0 },
        vector: withVector ? [0.1, 0.2] : undefined,
      },
    ]);
    return 1;
  },
};

describe("exportCollections", () => {
  const base = {
    qdrant: fakeQdrant as never,
    collections: ["col"],
    embedding: { provider: "mock", model: "m" },
    currentCollection: "col",
  };

  it("пишет шапку и куски; векторы — по выбору", async () => {
    const dir = await tmpDir();
    const [withoutVectors] = await exportCollections({ ...base, withVectors: false, destinationDir: dir });
    const j1 = JSON.parse(await fs.readFile(withoutVectors.file, "utf-8"));
    expect(j1.format).toBe("raghive-chunks");
    expect(j1.version).toBe(1);
    expect(j1.count).toBe(1);
    expect(j1.chunks[0].text).toBe("первый");
    expect(j1.chunks[0].vector).toBeUndefined();
    expect(j1.embedding).toEqual({ provider: "mock", model: "m" });

    const [withVectors] = await exportCollections({ ...base, withVectors: true, destinationDir: dir });
    const j2 = JSON.parse(await fs.readFile(withVectors.file, "utf-8"));
    expect(j2.chunks[0].vector).toEqual([0.1, 0.2]);
  });

  it("для чужой коллекции модель не выдумывает", async () => {
    const dir = await tmpDir();
    const [result] = await exportCollections({
      ...base,
      withVectors: false,
      destinationDir: dir,
      currentCollection: "another",
    });
    expect(JSON.parse(await fs.readFile(result.file, "utf-8")).embedding).toBeNull();
  });
});
