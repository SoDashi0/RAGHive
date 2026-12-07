// =============================================================================
// lib/update.ts — проверка обновлений и обновление через git.
//
// «Обновить RAGHive» работает так:
//   1. git fetch origin — узнаём свежие коммиты с GitHub;
//   2. сравниваем локальный HEAD и origin/main (сколько позади/впереди);
//   3. обновляемся ТОЛЬКО если рабочее дерево чистое и мы не впереди:
//      git pull --ff-only (никаких молчаливых слияний и потерь правок);
//   4. если поменялся package-lock.json — ставим зависимости (npm install).
//
// После обновления сервер нужно перезапустить (start.bat): подхватится новый
// код. В dev-режиме часть изменений подхватится сама, но перезапуск надёжнее.
// =============================================================================

import { execFile } from "child_process";
import { readFile } from "fs/promises";
import path from "path";
import { t } from "./i18n";
import { promisify } from "util";

const run = promisify(execFile);

/** Что известно про обновления. */
export interface UpdateInfo {
  /** Текущая версия из package.json. */
  currentVersion: string;
  /** Сколько коммитов есть на GitHub, а локально нет. */
  behind: number;
  /** Сколько локальных коммитов ещё не отправлено. */
  ahead: number;
  /** Есть ли незакоммиченные правки (обновляться в таком состоянии нельзя). */
  dirty: boolean;
  /** Можно ли безопасно обновить. */
  canUpdate: boolean;
  /** Человеческое объяснение. */
  message: string;
}

async function git(args: string[]): Promise<string> {
  const { stdout } = await run("git", args, {
    cwd: process.cwd(),
    windowsHide: true,
    timeout: 90_000,
  });
  return stdout.trim();
}

/** Версия приложения из package.json. */
export async function currentVersion(): Promise<string> {
  try {
    const raw = await readFile(path.join(process.cwd(), "package.json"), "utf-8");
    return String(JSON.parse(raw).version ?? "?");
  } catch {
    return "?";
  }
}

/** Проверить, есть ли обновления (делает сетевой git fetch). */
export async function checkUpdate(): Promise<UpdateInfo> {
  const current = await currentVersion();
  try {
    await git(["rev-parse", "--is-inside-work-tree"]);
    await git(["fetch", "--quiet", "origin"]);

    const dirty = (await git(["status", "--porcelain"])).length > 0;
    // left = наши коммиты (ahead), right = коммиты origin (behind).
    const [aheadStr, behindStr] = (await git([
      "rev-list",
      "--left-right",
      "--count",
      "HEAD...origin/main",
    ])).split(/\s+/);
    const ahead = Number(aheadStr) || 0;
    const behind = Number(behindStr) || 0;

    const canUpdate = behind > 0 && !dirty && ahead === 0;
    const message =
      behind === 0
        ? t("Установлена последняя версия.")
        : dirty
          ? t("Есть новая версия ({behind} коммитов), но есть незакоммиченные правки — обнови вручную.", { behind })
          : ahead > 0
            ? t("Есть новая версия ({behind}), но у тебя {ahead} своих коммитов — слей вручную.", { behind, ahead })
            : t("Доступно обновление: {behind} коммитов.", { behind });

    return { currentVersion: current, behind, ahead, dirty, canUpdate, message };
  } catch (err) {
    return {
      currentVersion: current,
      behind: 0,
      ahead: 0,
      dirty: false,
      canUpdate: false,
      message: t("Не удалось проверить обновления: {error}", { error: (err as Error).message }),
    };
  }
}

/** Применить обновление (безопасно: только fast-forward на чистом дереве). */
export async function applyUpdate(): Promise<{
  updated: boolean;
  message: string;
  needsRestart: boolean;
}> {
  const info = await checkUpdate();
  if (!info.canUpdate) return { updated: false, message: info.message, needsRestart: false };

  try {
    const before = await git(["rev-parse", "HEAD"]);
    await git(["pull", "--ff-only"]);
    const after = await git(["rev-parse", "HEAD"]);

    // Что поменялось: важно понять, нужны ли npm install и перезапуск.
    const changed = (await git(["diff", "--name-only", before, after]))
      .split(/\r?\n/)
      .filter(Boolean);

    let installed = false;
    if (changed.some((f) => f === "package.json" || f === "package-lock.json")) {
      await run("npm", ["install"], {
        cwd: process.cwd(),
        shell: true,
        windowsHide: true,
        timeout: 300_000,
      });
      installed = true;
    }

    const needsRestart = changed.some(
      (f) =>
        f.startsWith("lib/") ||
        f.startsWith("app/api/") ||
        f.startsWith("mcp/") ||
        f.startsWith("instrumentation") ||
        f === "package.json" ||
        f === "next.config.ts",
    );
    const version = await currentVersion();
    return {
      updated: true,
      message: `${t("Обновлено до v{version}", { version })}${installed ? t(", зависимости установлены") : ""}. ${
        needsRestart ? t("Перезапусти консоль (start.bat), чтобы всё подхватилось.") : t("Изменения подхватятся сами.")
      }`,
      needsRestart,
    };
  } catch (err) {
    return {
      updated: false,
      message: t("Не удалось обновить: {error}", { error: (err as Error).message }),
      needsRestart: false,
    };
  }
}
