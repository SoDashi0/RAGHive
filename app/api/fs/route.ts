// =============================================================================
// app/api/fs/route.ts - a filesystem browser for picking folders.
//
// Why: a browser physically cannot hand a web page an arbitrary path on disk
// (D:\documents etc.). So disk navigation is done by the server, and the UI
// draws the folder list. This is a local tool on the user's machine, so no
// extra "protection" against browsing disks is needed or done here.
// =============================================================================

import { NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";

export const dynamic = "force-dynamic";

const IS_WINDOWS = process.platform === "win32";

/** On Windows show all connected drives (C:\, E:\, ...). */
async function windowsDrives(): Promise<string[]> {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
  const drives: string[] = [];
  await Promise.all(
    letters.map(async (letter) => {
      const root = `${letter}:\\`;
      try {
        await fs.access(root);
        drives.push(root);
      } catch {
        // No drive - silently skip.
      }
    }),
  );
  return drives.sort();
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const requested = searchParams.get("path") ?? "";

  try {
    // No path: return the roots - drives on Windows, "/" on Linux/macOS.
    if (!requested) {
      if (IS_WINDOWS) {
        const drives = await windowsDrives();
        return NextResponse.json({ path: "", parent: null, entries: [], drives });
      }
      const entries = await readDir("/");
      return NextResponse.json({ path: "/", parent: null, entries, drives: [] });
    }

    const dir = path.resolve(requested);
    const entries = await readDir(dir);
    const parent = path.dirname(dir) === dir ? null : path.dirname(dir);
    const drives = IS_WINDOWS && /^[A-Z]:\\?$/i.test(dir) ? await windowsDrives() : [];
    return NextResponse.json({ path: dir, parent, entries, drives });
  } catch (err) {
    return NextResponse.json(
      { error: `Не удалось открыть «${requested}»: ${(err as Error).message}` },
      { status: 400 },
    );
  }
}

/** Folders only, sorted by name; access errors are skipped. */
async function readDir(dir: string) {
  const items = await fs.readdir(dir, { withFileTypes: true });
  return items
    .filter((item) => item.isDirectory())
    .map((item) => ({
      name: item.name,
      path: path.join(dir, item.name),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
