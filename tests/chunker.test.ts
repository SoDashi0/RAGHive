// Тесты чтения файлов и нарезки на куски (наследник convert.py).
import { describe, expect, it } from "vitest";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { charsPerToken, chunkText, makeChunks, parseFileToText } from "../lib/chunker";

/** Сохранить содержимое во временный файл и вернуть путь. */
async function tmpFile(name: string, content: Buffer | string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "raghive-test-"));
  const file = path.join(dir, name);
  await fs.writeFile(file, content);
  return file;
}

/** UTF-16BE без BOM: переставляем байты у LE-буфера. */
function utf16be(text: string): Buffer {
  const le = Buffer.from(text, "utf16le");
  const be = Buffer.alloc(le.length);
  for (let i = 0; i < le.length; i += 2) {
    be[i] = le[i + 1];
    be[i + 1] = le[i];
  }
  return be;
}

describe("чтение кодировок", () => {
  const text = "Привет, мир! Это русский текст.";

  it("UTF-8", async () => {
    expect(await parseFileToText(await tmpFile("a.txt", Buffer.from(text, "utf-8")))).toBe(text);
  });

  it("UTF-8 с BOM", async () => {
    const raw = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, "utf-8")]);
    expect(await parseFileToText(await tmpFile("b.txt", raw))).toBe(text);
  });

  it("UTF-16 LE с BOM", async () => {
    const raw = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]);
    expect(await parseFileToText(await tmpFile("c.txt", raw))).toBe(text);
  });

  it("UTF-16 LE без BOM (эвристика)", async () => {
    expect(await parseFileToText(await tmpFile("d.txt", Buffer.from(text, "utf16le")))).toBe(text);
  });

  it("UTF-16 BE без BOM (эвристика)", async () => {
    expect(await parseFileToText(await tmpFile("e.txt", utf16be(text)))).toBe(text);
  });

  it("cp1251", async () => {
    // «Привет» в windows-1251: П CF, р F0, и E8, в E2, е E5, т F2.
    const raw = Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2]);
    expect(await parseFileToText(await tmpFile("f.txt", raw))).toBe("Привет");
  });

  it("JSON: достаём строковые значения, BOM срезаем", async () => {
    const raw = "\uFEFF" + JSON.stringify({ имя: "Гримбальд", роль: "хранитель", этажи: 3 });
    const got = await parseFileToText(await tmpFile("g.json", raw));
    expect(got).toContain("Гримбальд");
    expect(got).toContain("3"); // числа тоже попадают в текст (как в convert.py)
  });

  it("JSONL: битая строка не роняет файл", async () => {
    const raw = '{"a":"первый"}\nэто не json\n{"b":"второй"}';
    const got = await parseFileToText(await tmpFile("h.jsonl", raw));
    expect(got).toContain("первый");
    expect(got).toContain("второй");
  });
});

describe("нарезка", () => {
  /** Настройки по умолчанию для тестов (режим окна). */
  const opts = (over: Record<string, unknown> = {}) => ({
    size: 1000,
    overlap: 100,
    mode: "window" as const,
    minWords: 15,
    limitParagraphs: true,
    ...over,
  });

  it("окно в токенах с перекрытием", () => {
    // Латиница: ~4 символа на токен -> 1000 токенов = ~4000 символов.
    const text = "word ".repeat(2000); // 10000 символов
    const chunks = chunkText(text, opts(), false);
    expect(chunks.length).toBe(3); // 0..4000, 3600..7600, 7200..10000
    // перекрытие: хвост первого куска = начало второго (100 токенов = 400 символов)
    expect(chunks[0].slice(-400)).toBe(chunks[1].slice(0, 400));
  });

  it("оценка токенов: кириллица дороже латиницы", () => {
    expect(charsPerToken("привет мир")).toBeLessThan(charsPerToken("hello world"));
  });

  it("markdown режется по заголовкам", () => {
    const md = "# A\nshort\n# B\nsecond";
    expect(chunkText(md, opts(), true)).toEqual(["# A\nshort", "# B\nsecond"]);
  });

  it("стабильные id: одинаковый вход -> одинаковый uuid", () => {
    const a = makeChunks("f.txt", "hello", opts(), false);
    const b = makeChunks("f.txt", "hello", opts(), false);
    expect(a[0].uuid).toBe(b[0].uuid);
    expect(a[0].key).toContain("f.txt|0|hello");
  });
});

describe("нарезка по абзацам", () => {
  const paraOpts = (over: Record<string, unknown> = {}) => ({
    size: 200,
    overlap: 0,
    mode: "paragraphs" as const,
    minWords: 3,
    limitParagraphs: true,
    ...over,
  });

  it("один абзац = один кусок", () => {
    const text =
      "Первый абзац из нескольких слов.\n\nВторой абзац тоже из слов.\n\nТретий абзац.";
    expect(chunkText(text, paraOpts(), false).length).toBe(3);
  });

  it("мелкий абзац клеится со следующим", () => {
    const text = "Да.\n\nДлинный абзац с достаточным количеством слов для нарезки.";
    const chunks = chunkText(text, paraOpts(), false);
    expect(chunks.length).toBe(1);
    expect(chunks[0]).toContain("Да.");
    expect(chunks[0]).toContain("Длинный абзац");
  });

  it("огромный абзац режется, и ни одно слово не теряется", () => {
    const long = Array.from({ length: 300 }, (_, i) => `слово${i}`).join(" ");
    const chunks = chunkText(long, paraOpts({ size: 50 }), false);
    expect(chunks.length).toBeGreaterThan(1);
    const covered = new Set(chunks.flatMap((c) => c.split(/\s+/)));
    expect(Array.from({ length: 300 }, (_, i) => `слово${i}`).every((w) => covered.has(w))).toBe(
      true,
    );
  });

  it("заголовок начинает новый кусок", () => {
    const text =
      "Абзац до заголовка, нормальный по размеру.\n\n# Заголовок\n\nТекст после заголовка.";
    const chunks = chunkText(text, paraOpts(), true);
    expect(chunks.some((c) => c.startsWith("# Заголовок"))).toBe(true);
  });

  it("нахлёст добавляет хвост прошлого куска", () => {
    const text = "Абзац один с большим количеством слов.\n\nАбзац два с большим количеством слов.";
    const noOverlap = chunkText(text, paraOpts(), false);
    const withOverlap = chunkText(text, paraOpts({ overlap: 5 }), false);
    expect(withOverlap[1].length).toBeGreaterThan(noOverlap[1].length);
  });
});
