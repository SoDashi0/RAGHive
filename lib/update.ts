// =============================================================================
// lib/update.ts - checking for updates and updating through git.
//
// The update button works like this:
//   1. git fetch origin - learn about fresh commits on GitHub;
//   2. compare local HEAD with origin/main (how far behind/ahead);
//   3. update ONLY if the working tree is clean and we are not ahead:
//      git pull --ff-only (no silent merges, no lost edits);
//   4. if package-lock.json changed - install dependencies (npm install).
//
// After updating, restart the server (start.bat) to load the new code.
// In dev mode some changes apply by themselves, but a restart is safer.
// =============================================================================

import { execFile } from "child_process";
import { readFile } from "fs/promises";
import path from "path";
import { t } from "./i18n";
import { promisify } from "util";

const run = promisify(execFile);

/** What is known about updates. */
export interface UpdateInfo {
  /** Current version from package.json. */
  currentVersion: string;
  /** How many commits exist on GitHub but not locally. */
  behind: number;
  /** How many local commits are not pushed yet. */
  ahead: number;
  /** Whether there are uncommitted edits (updating is unsafe then). */
  dirty: boolean;
  /** Whether it is safe to update. */
  canUpdate: boolean;
  /** Human-readable explanation. */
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

/** Application version from package.json. */
export async function currentVersion(): Promise<string> {
  try {
    const raw = await readFile(path.join(process.cwd(), "package.json"), "utf-8");
    return String(JSON.parse(raw).version ?? "?");
  } catch {
    return "?";
  }
}

/** Check for updates (performs a network git fetch). */
export async function checkUpdate(): Promise<UpdateInfo> {
  const current = await currentVersion();
  try {
    await git(["rev-parse", "--is-inside-work-tree"]);
    await git(["fetch", "--quiet", "origin"]);

    const dirty = (await git(["status", "--porcelain"])).length > 0;
    // left = our commits (ahead), right = origin commits (behind).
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

/** Apply the update (safe: fast-forward only, on a clean tree). */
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

    // What changed: decides whether npm install and a restart are needed.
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
