// =============================================================================
// lib/opencode-process.ts — поиск, закрытие и повторный запуск opencode.
//
// Зачем: перед ручной индексацией (особенно полной пересборкой с чисткой
// кэша) opencode лучше закрыть — он держит файлы wiki/rag_db и может мешать
// корректной работе связки «RAG-база + opencode».
// После завершения индексации консоль сама откроет его снова (если закрывала).
//
// ВАЖНО: ищем по ТОЧНЫМ именам процессов (OpenCode.exe, opencode-cli.exe,
// opencode-pty.exe), а НЕ по командной строке: матч по строке «opencode»
// ловит случайные процессы (например, любой скрипт, где это слово есть).
//
// Автоиндексация этот модуль НЕ трогает: вотчер работает фоном и opencode
// никогда не закрывает.
// =============================================================================

import { execFile, spawn } from "child_process";
import { promisify } from "util";

const run = promisify(execFile);

/** Точные имена процессов opencode: Electron-оболочка, CLI-агент, терминал. */
const PROCESS_NAMES = ["OpenCode.exe", "opencode-cli.exe", "opencode-pty.exe"];

export interface OpenCodeProcess {
  pid: number;
  name: string;
  path?: string;
}

/** Что из opencode запущено сейчас (пусто на не-Windows или если ничего нет). */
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
 * Закрыть все найденные процессы opencode (деревом: Electron плодит дочерние).
 *
 * Тонкость: убив главный процесс с /T, дочерние умирают сами, и следующий
 * taskkill по их PID отвечает «не удалось найти процесс». Это НЕ ошибка.
 * Поэтому после попыток проверяем живость ИМЕННО этих PID, а не текст ошибки.
 */
export async function closeOpenCode(
  processes: OpenCodeProcess[],
): Promise<{ closed: number; failed: { pid: number; message: string }[] }> {
  const pids = [...new Set(processes.map((p) => p.pid))];

  for (const pid of pids) {
    if (!isAlive(pid)) continue; // уже мёртв (убит вместе с родителем)
    try {
      await run("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { windowsHide: true });
    } catch {
      // Причину не разбираем: ниже проверим по факту, жив ли он.
    }
  }

  // Завершение процесса асинхронное: даём Windows до ~1 секунды.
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

/** Жив ли процесс с таким PID (проверка без убийства, signal 0). */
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
 * Открыть opencode снова. Запускаем только саму оболочку OpenCode.exe
 * (CLI и терминал она поднимет сама). Возвращает, что открыли.
 */
export async function launchOpenCode(exePaths: string[]): Promise<{ opened: string[] }> {
  if (process.platform !== "win32") return { opened: [] };
  const app = exePaths.find((p) => /OpenCode\.exe$/i.test(p));
  if (!app) return { opened: [] };
  spawn(app, [], { detached: true, stdio: "ignore" }).unref();
  return { opened: [app] };
}

/**
 * Поднять окно opencode на передний план (если он запущен).
 * Через user32: приложение Electron может висеть свёрнутым или позади.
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
  # 9 = SW_RESTORE: разворачивает, если окно свёрнуто.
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
