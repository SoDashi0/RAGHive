// =============================================================================
// lib/opencode-process.ts — поиск, закрытие и повторный запуск opencode.
//
// Зачем: перед ручной индексацией (особенно полной пересборкой с чисткой
// кэша) opencode лучше закрыть — он держит файлы wiki/rag_db и может мешать
// корректной работе связки «RAG-база + opencode».
// После завершения и��дексации консоль сама откроет его снова (если закрывала).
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

/** Закрыть все найденные процессы opencode (деревом: Electron плодит дочерние). */
export async function closeOpenCode(
  processes: OpenCodeProcess[],
): Promise<{ closed: number; failed: { pid: number; message: string }[] }> {
  const result: { closed: number; failed: { pid: number; message: string }[] } = {
    closed: 0,
    failed: [],
  };
  for (const pid of [...new Set(processes.map((p) => p.pid))]) {
    try {
      await run("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { windowsHide: true });
      result.closed++;
    } catch (err) {
      const message = String((err as Error).message);
      // Процесс уже умер сам (дерево убили раньше) — это не ошибка.
      if (/not found|не найден/i.test(message)) continue;
      result.failed.push({ pid, message });
    }
  }
  return result;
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
