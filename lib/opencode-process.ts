// =============================================================================
// lib/opencode-process.ts - finding, closing and relaunching opencode.
//
// Before a manual indexing run (especially a full rebuild with cache cleanup)
// opencode is better closed: it keeps wiki/rag_db files open and can interfere
// with the RAG base + opencode pair. After indexing the console reopens it
// (if it was closed).
//
// IMPORTANT: processes are matched by EXACT names (OpenCode.exe,
// opencode-cli.exe, opencode-pty.exe), NOT by command line: matching the word
// "opencode" catches random processes that merely mention it.
//
// Auto-indexing never uses this module: the watcher runs in the background and
// never closes opencode.
// =============================================================================

import { execFile, spawn } from "child_process";
import { promisify } from "util";

const run = promisify(execFile);

/** Exact opencode process names: Electron shell, CLI agent, terminal. */
const PROCESS_NAMES = ["OpenCode.exe", "opencode-cli.exe", "opencode-pty.exe"];

export interface OpenCodeProcess {
  pid: number;
  name: string;
  path?: string;
}

/** What opencode is running now (empty on non-Windows or when nothing runs). */
export async function findOpenCodeProcesses(): Promise<OpenCodeProcess[]> {
  if (process.platform !== "win32") return [];
  try {
    const filter = PROCESS_NAMES.map((name) => `Name='${name}'`).join(" OR ");
    const { stdout } = await run(
      "powershell.exe",
      [
        "-NoProfile",
        "-Command",
        `Get-CimInstance Win32_Process -Filter "${filter}" | Select-Object ProcessId, Name, ExecutablePath | ConvertTo-Json -Compress`,
      ],
      { windowsHide: true, timeout: 15_000 },
    );
    const parsed = JSON.parse(stdout.trim() || "[]");
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.map((p: Record<string, unknown>) => ({
      pid: Number(p.ProcessId),
      name: String(p.Name),
      path: p.ExecutablePath ? String(p.ExecutablePath) : undefined,
    }));
  } catch {
    return [];
  }
}

/**
 * Close all found opencode processes (as a tree: Electron spawns children).
 *
 * Subtlety: after killing the main process with /T, the children die too and
 * the next taskkill for their PID says "process not found". That is NOT an
 * error, so liveness of exactly these PIDs is checked instead of error text.
 */
export async function closeOpenCode(
  processes: OpenCodeProcess[],
): Promise<{ closed: number; failed: { pid: number; message: string }[] }> {
  const pids = [...new Set(processes.map((p) => p.pid))];

  for (const pid of pids) {
    if (!isAlive(pid)) continue; // already dead (killed with its parent)
    try {
      await run("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { windowsHide: true });
    } catch {
      // The reason is not parsed: liveness is checked below.
    }
  }

  // Process termination is asynchronous: give Windows up to ~1 second.
  let survivors = pids.filter(isAlive);
  for (let i = 0; i < 3 && survivors.length; i++) {
    await sleep(400);
    survivors = survivors.filter(isAlive);
  }

  return {
    closed: pids.length - survivors.length,
    failed: survivors.map((pid) => ({ pid, message: "процесс всё ещё работает" })),
  };
}

/** Is a process with this PID alive (a check without killing, signal 0). */
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Launch opencode again. Only the OpenCode.exe shell is started (it spawns
 * the CLI and terminal itself). Returns what was launched.
 */
export async function launchOpenCode(exePaths: string[]): Promise<{ opened: string[] }> {
  if (process.platform !== "win32") return { opened: [] };
  const app = exePaths.find((p) => /OpenCode\.exe$/i.test(p));
  if (!app) return { opened: [] };
  spawn(app, [], { detached: true, stdio: "ignore" }).unref();
  return { opened: [app] };
}

/**
 * Bring the opencode window to the front (if running).
 * Via user32: an Electron app may be minimized or behind other windows.
 */
export async function focusOpenCode(): Promise<boolean> {
  if (process.platform !== "win32") return false;
  const script = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class NativeWin {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
"@
$p = Get-Process OpenCode -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if ($p) {
  # 9 = SW_RESTORE: restores the window if it is minimized.
  [NativeWin]::ShowWindow($p.MainWindowHandle, 9) | Out-Null
  [NativeWin]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
  Write-Output 'ok'
} else { Write-Output 'no-window' }
`;
  try {
    const { stdout } = await run("powershell.exe", ["-NoProfile", "-Command", script], {
      windowsHide: true,
      timeout: 15_000,
    });
    return stdout.trim() === "ok";
  } catch {
    return false;
  }
}
