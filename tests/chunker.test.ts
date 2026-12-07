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
  it("окно в токенах с перекрытием", () => {
    // Латиница: ~4 символа на токен -> 1000 токенов = ~4000 символов.
    const text = "word ".repeat(2000); // 10000 символов
    const chunks = chunkText(text, 1000, 100, false);
    expect(chunks.length).toBe(3); // 0..4000, 3600..7600, 7200..10000
    // перекрытие: хвост первого куска = начало второго (100 токенов = 400 символов)
    expect(chunks[0].slice(-400)).toBe(chunks[1].slice(0, 400));
  });

  it("оценка токенов: кириллица дороже латиницы", () => {
    expect(charsPerToken("привет мир")).toBeLessThan(charsPerToken("hello world"));
  });

  it("markdown режется по заголовкам", () => {
    const md = "# A\nshort\n# B\nsecond";
    expect(chunkText(md, 1000, 100, true)).toEqual(["# A\nshort", "# B\nsecond"]);
  });

  it("стабильные id: одинаковый вход -> одинаковый uuid", () => {
    const a = makeChunks("f.txt", "hello", 1000, 100, false);
    const b = makeChunks("f.txt", "hello", 1000, 100, false);
    expect(a[0].uuid).toBe(b[0].uuid);
    expect(a[0].key).toContain("f.txt|0|hello");
  });
});
