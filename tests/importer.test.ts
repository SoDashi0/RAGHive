// Тесты импорта: разбор форматов и заливка в фейковый Qdrant.
import { describe, expect, it } from "vitest";
import { normalizeId, parseImport, runImport } from "../lib/importer";

/** Файл в нашем формате. */
function ourFile(over: Record<string, unknown> = {}): string {
  return JSON.stringify({
    format: "raghive-chunks",
    version: 1,
    collection: "colA",
    embedding: { provider: "ollama", model: "m" },
    withVectors: true,
    count: 2,
    chunks: [
      {
        id: "11111111-1111-1111-1111-111111111111",
        text: "кусок один",
        source: "src",
        rel_path: "a.txt",
        chunk_index: 0,
        file_hash: "h",
        indexed_at: "t",
        vector: [0.1, 0.2],
      },
      {
        id: "22222222-2222-2222-2222-222222222222",
        text: "кусок два",
        source: "src",
        rel_path: "a.txt",
        chunk_index: 1,
        file_hash: "h",
        indexed_at: "t",
        vector: [0.3, 0.4],
      },
    ],
    ...over,
  });
}

describe("parseImport", () => {
  it("разбирает наш формат", () => {
    const parsed = parseImport("f.json", ourFile());
    expect(parsed.chunks.length).toBe(2);
    expect(parsed.withVectors).toBe(true);
    expect(parsed.dim).toBe(2);
    expect(parsed.embedding?.model).toBe("m");
  });

  it("принимает старое имя формата", () => {
    const parsed = parseImport("f.json", ourFile({ format: "rag-console-chunks" }));
    expect(parsed.chunks.length).toBe(2);
  });

  it("разбирает старый chunks.json (массив convert.py)", () => {
    const legacy = JSON.stringify([
      { id: "abcdef123456", memory: "старый кусок", metadata: { source: "old/legacy.txt", chunk_index: 0 } },
    ]);
    const parsed = parseImport("chunks.json", legacy);
    expect(parsed.withVectors).toBe(false);
    expect(parsed.chunks[0].text).toBe("старый кусок");
    expect(parsed.chunks[0].relPath).toBe("old/legacy.txt");
  });

  it("отклоняет мусор", () => {
    expect(() => parseImport("x", "{не json")).toThrow(/JSON/);
    expect(() => parseImport("x", '{"a":1}')).toThrow(/формат/);
    expect(() => parseImport("x", '{"format":"raghive-chunks","version":1,"chunks":[]}')).toThrow(
      /кусков/,
    );
  });
});

describe("normalizeId", () => {
  it("UUID приводится к нижнему регистру, число остаётся", () => {
    expect(normalizeId("AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE", "t")).toBe(
      "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
    );
    expect(normalizeId(123, "t")).toBe("123");
  });

  it("легаси-ид превращается в стабильный UUID", () => {
    const a = normalizeId("abcdef123456", "текст");
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(normalizeId("abcdef123456", "текст")).toBe(a);
  });
});

/** Фейковый Qdrant в памяти. */
function fakeQdrant() {
  const store = new Map<string, Map<string, unknown>>();
  const dims = new Map<string, number>();
  const fake = {
    store,
    dims,
    listCollections: async () => [...store.keys()],
    collectionInfo: async (n: string) =>
      store.has(n)
        ? { exists: true, dim: dims.get(n), pointsCount: store.get(n)!.size }
        : { exists: false },
    createCollection: async (n: string, d: number) => {
      store.set(n, new Map());
      dims.set(n, d);
    },
    deleteAllPoints: async (n: string) => {
      store.get(n)?.clear();
    },
    upsertPoints: async (n: string, points: { id: string }[]) => {
      for (const point of points) store.get(n)!.set(point.id, point);
    },
  };
  return fake;
}

const embedder = {
  providerId: "mock",
  model: "m",
  dim: 2,
  embed: async (texts: string[]) => texts.map(() => [0.1, 0.2]),
};

describe("runImport", () => {
  it("заливает точки в новую коллекцию", async () => {
    const qdrant = fakeQdrant();
    const result = await runImport({
      qdrant: qdrant as never,
      embedder: embedder as never,
      currentDim: 2,
      files: [parseImport("f.json", ourFile())],
      options: {
        target: { mode: "new", name: "c1" },
        writeMode: "merge",
        updateManifest: false,
        vectorPolicy: "as-is",
      },
    });
    expect(result.pointsWritten).toBe(2);
    expect(result.filesImported).toBe(1);
    expect(qdrant.store.get("c1")!.size).toBe(2);
  });

  it("перевекторизует файл без векторов", async () => {
    const file = parseImport("f.json", ourFile());
    for (const chunk of file.chunks) delete chunk.vector;
    file.withVectors = false;
    file.dim = undefined;
    const qdrant = fakeQdrant();
    const result = await runImport({
      qdrant: qdrant as never,
      embedder: embedder as never,
      currentDim: 2,
      files: [file],
      options: {
        target: { mode: "new", name: "c2" },
        writeMode: "merge",
        updateManifest: false,
        vectorPolicy: "as-is",
      },
    });
    expect(result.revectorizedChunks).toBe(2);
    expect(qdrant.store.get("c2")!.size).toBe(2);
  });

  it("сообщает об ошибке при несовпадении размерности", async () => {
    const qdrant = fakeQdrant();
    await qdrant.createCollection("c3", 3);
    const result = await runImport({
      qdrant: qdrant as never,
      embedder: embedder as never,
      currentDim: 2,
      files: [parseImport("f.json", ourFile())],
      options: {
        target: { mode: "existing", collections: ["c3"] },
        writeMode: "merge",
        updateManifest: false,
        vectorPolicy: "as-is",
      },
    });
    expect(result.filesFailed).toBe(1);
    expect(result.errors[0].message).toMatch(/размерность/);
  });

  it("«заменить всё» очищает коллекцию перед заливкой", async () => {
    const qdrant = fakeQdrant();
    await qdrant.createCollection("c4", 2);
    await qdrant.upsertPoints("c4", [{ id: "старый" } as never]);
    const result = await runImport({
      qdrant: qdrant as never,
      embedder: embedder as never,
      currentDim: 2,
      files: [parseImport("f.json", ourFile())],
      options: {
        target: { mode: "existing", collections: ["c4"] },
        writeMode: "replace",
        updateManifest: false,
        vectorPolicy: "as-is",
      },
    });
    expect(result.pointsWritten).toBe(2);
    expect(qdrant.store.get("c4")!.has("старый")).toBe(false);
  });
});
