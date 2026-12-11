// Config tests: defaults and safe merging of patches.
import { describe, expect, it } from "vitest";
import { defaultConfig, mergeConfig } from "../lib/config";
import { AppConfig } from "../lib/types";

describe("defaultConfig", () => {
  it("содержит все ключевые секции", () => {
    const d = defaultConfig();
    expect(d.retrieval.hybrid.mode).toBe("off");
    expect(d.retrieval.smartCutoff.enabled).toBe(false);
    expect(d.autoIndex.schedule.unit).toBe("hours");
    expect(d.history.maxEntries).toBeGreaterThan(0);
    expect(d.exportSettings.destination).toBe("downloads");
    expect(d.embedding.savedConnections).toEqual([]);
  });
});

describe("mergeConfig", () => {
  it("сливает вложенные настройки, не теряя остальное", () => {
    const current = defaultConfig();
    const next = mergeConfig(current, {
      retrieval: { hybrid: { weight: 0.9 } },
    } as never);
    expect(next.retrieval.hybrid.weight).toBe(0.9);
    expect(next.retrieval.hybrid.mode).toBe(current.retrieval.hybrid.mode);
    expect(next.retrieval.limit).toBe(current.retrieval.limit);
    expect(next.retrieval.smartCutoff.relativeRatio).toBe(
      current.retrieval.smartCutoff.relativeRatio,
    );
  });

  it("пустой apiKey в патче не затирает сохранённый ключ", () => {
    const current: AppConfig = defaultConfig();
    current.embedding.openai.apiKey = "secret";
    const next = mergeConfig(current, { embedding: { openai: { apiKey: "" } } } as never);
    expect(next.embedding.openai.apiKey).toBe("secret");
  });

  it("apiKeyUpdate явно перезаписывает ключ", () => {
    const current = defaultConfig();
    current.embedding.openai.apiKey = "old";
    const next = mergeConfig(current, { apiKeyUpdate: "new" } as never);
    expect(next.embedding.openai.apiKey).toBe("new");
  });

  it("список источников заменяется целиком, а не сливается по индексам", () => {
    const current = defaultConfig();
    current.sources = [
      { id: "a", path: "A", extensions: [".txt"], excludeDirPrefixes: [] },
      { id: "b", path: "B", extensions: [".txt"], excludeDirPrefixes: [] },
    ];
    const next = mergeConfig(current, { sources: [] } as never);
    expect(next.sources).toEqual([]);
  });
});
