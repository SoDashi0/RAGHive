// Тесты аккуратной правки JSONC (конфиг opencode с комментариями).
import { describe, expect, it } from "vitest";
import { findKey, findMatchingBrace, stripJsonc, upsertMcpServerJsonc } from "../lib/jsonc";

const entry = { type: "local", command: ["node", "x/mcp/search.mjs"], enabled: true };

describe("stripJsonc", () => {
  it("убирает комментарии и висячие запятые, но не трогает // внутри строк", () => {
    const raw = `{
      // строка комментария
      "url": "http://localhost:6333", /* блок */
      "list": [1, 2,],
    }`;
    expect(JSON.parse(stripJsonc(raw))).toEqual({ url: "http://localhost:6333", list: [1, 2] });
  });
});

describe("upsertMcpServerJsonc", () => {
  it("добавляет mcp в пустой объект", () => {
    const parsed = JSON.parse(stripJsonc(upsertMcpServerJsonc("{}", entry)));
    expect(parsed.mcp.servers.raghive.command).toEqual(entry.command);
  });

  it("добавляет к существующим ключам", () => {
    const parsed = JSON.parse(stripJsonc(upsertMcpServerJsonc('{\n  "a": 1\n}', entry)));
    expect(parsed.a).toBe(1);
    expect(parsed.mcp.servers.raghive.enabled).toBe(true);
  });

  it("сохраняет комментарии и другие серверы", () => {
    const raw = `{
  // мой конфиг
  "mcp": {
    "servers": {
      "old": { "type": "local" } // старый
    }
  }
}`;
    const out = upsertMcpServerJsonc(raw, entry);
    expect(out).toContain("// мой конфиг");
    expect(out).toContain("// старый");
    const parsed = JSON.parse(stripJsonc(out));
    expect(parsed.mcp.servers.old.type).toBe("local");
    expect(parsed.mcp.servers.raghive.enabled).toBe(true);
  });

  it("заменяет существующую запись raghive", () => {
    const raw = '{ "mcp": { "servers": { "raghive": { "command": ["node", "wrong"] } } } }';
    const parsed = JSON.parse(stripJsonc(upsertMcpServerJsonc(raw, entry)));
    expect(parsed.mcp.servers.raghive.command).toEqual(entry.command);
  });

  it("добавляет servers, если mcp есть, а servers нет", () => {
    const parsed = JSON.parse(stripJsonc(upsertMcpServerJsonc('{ "mcp": { "enabled": true } }', entry)));
    expect(parsed.mcp.enabled).toBe(true);
    expect(parsed.mcp.servers.raghive.type).toBe("local");
  });
});

describe("навигация по тексту", () => {
  it("findKey не путается на строке, где встречается имя ключа", () => {
    const raw = '{ "x": "mcp", "mcp": { "servers": {} } }';
    expect(raw[findKey(raw, "mcp")]).toBe("{");
  });

  it("findMatchingBrace находит парную скобку с учётом строк", () => {
    const raw = '{ "a": { "b": [1, 2], "s": "}" }, "c": 3 }';
    const start = findKey(raw, "a");
    const end = findMatchingBrace(raw, start);
    expect(raw.slice(start, end + 1)).toBe('{ "b": [1, 2], "s": "}" }');
  });
});
