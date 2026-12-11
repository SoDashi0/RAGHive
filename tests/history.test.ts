// Tests for the indexing journal retention rules.
import { describe, expect, it } from "vitest";
import { pruneEntries } from "../lib/history";
import { HistoryEntry, HistorySettings } from "../lib/types";

const now = Date.parse("2026-12-06T12:00:00Z");

/** An entry finished N hours ago. */
function entry(id: string, hoursAgo: number): HistoryEntry {
  return {
    id,
    startedAt: new Date(now - hoursAgo * 3600_000).toISOString(),
    finishedAt: new Date(now - hoursAgo * 3600_000).toISOString(),
    durationMs: 1000,
    mode: "incremental",
    status: "done",
    filesTotal: 0,
    filesSkipped: 0,
    filesUpdated: 0,
    filesDeleted: 0,
    chunksAdded: 0,
    errors: [],
  };
}

function settings(over: Partial<HistorySettings> = {}): HistorySettings {
  return { maxEntries: 0, maxAgeValue: 0, maxAgeUnit: "hours", ...over };
}

const entries = [entry("a", 1), entry("b", 10), entry("c", 100), entry("d", 1000)];

describe("pruneEntries", () => {
  it("без лимитов ничего не удаляет и сортирует свежие сверху", () => {
    expect(pruneEntries(entries, settings(), now).map((e) => e.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("ограничение по количеству", () => {
    expect(pruneEntries(entries, settings({ maxEntries: 2 }), now).map((e) => e.id)).toEqual([
      "a",
      "b",
    ]);
  });

  it("самоочистка по возрасту в часах", () => {
    expect(
      pruneEntries(entries, settings({ maxAgeValue: 50, maxAgeUnit: "hours" }), now).map((e) => e.id),
    ).toEqual(["a", "b"]);
  });

  it("самоочистка по возрасту в днях", () => {
    expect(
      pruneEntries(entries, settings({ maxAgeValue: 5, maxAgeUnit: "days" }), now).map((e) => e.id),
    ).toEqual(["a", "b", "c"]);
  });

  it("возраст и количество работают вместе", () => {
    expect(
      pruneEntries(entries, settings({ maxEntries: 1, maxAgeValue: 5, maxAgeUnit: "days" }), now).map(
        (e) => e.id,
      ),
    ).toEqual(["a"]);
  });
});
