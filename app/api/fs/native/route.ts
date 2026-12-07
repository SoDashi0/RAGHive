// =============================================================================
// app/api/fs/native/route.ts — обычный виндовый проводник для выбора пути.
//
// POST { type: "folder" | "file" } -> { path } (null, если пользователь закрыл)
//
// Почему так: браузер не отдаёт веб-странице полный путь к папке (это защита),
// а консоль запущена на ТОЙ ЖЕ машине, что и пользователь, поэтому диалог
// показывает сам сервер через Windows Forms и возвращает настоящий путь.
// Встроенный браузер папок (/api/fs) остаётся для остальных мест.
//
// Внимание: окно диалога появляется поверх (TopMost) и ждёт выбора до 5 минут.
// =============================================================================

import { NextResponse } from "next/server";
import { t } from "@/lib/i18n";
import { execFile } from "child_process";
import { promisify } from "util";

const run = promisify(execFile);

export const dynamic = "force-dynamic";

/** Владелец-форма: делает диалог поверх остальных окон, без лишних кнопок. */
const OWNER_FORM = `
# Кириллица в выбранном пути: powershell пишет в консольной кодировке (cp866),
# а сервер читает stdout как UTF-8. Поэтому явно переводим вывод в UTF-8.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.WindowState = 'Minimized'
`;

const FOLDER_SCRIPT = `${OWNER_FORM}
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = 'Выбери папку для индексации'
$dialog.ShowNewFolderButton = $false
if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dialog.SelectedPath }
$owner.Dispose()
`;

const FILE_SCRIPT = `${OWNER_FORM}
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Title = 'Выбери файл для индексации'
$dialog.Filter = 'Все файлы (*.*)|*.*'
$dialog.CheckFileExists = $true
if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dialog.FileName }
$owner.Dispose()
`;

export async function POST(req: Request) {
  if (process.platform !== "win32") {
    return NextResponse.json(
      { error: t("Нативный проводник доступен только на Windows") },
      { status: 400 },
    );
  }
  const { type } = (await req.json().catch(() => ({}))) as { type?: string };
  if (type !== "folder" && type !== "file") {
    return NextResponse.json({ error: t("type должен быть folder или file") }, { status: 400 });
  }

  try {
    // powershell.exe (Windows PowerShell 5.1) с -STA: WinForms требует STA.
    const { stdout } = await run(
      "powershell.exe",
      ["-NoProfile", "-STA", "-Command", type === "folder" ? FOLDER_SCRIPT : FILE_SCRIPT],
      { timeout: 300_000, windowsHide: true },
    );
    const picked = stdout.trim();
    return NextResponse.json({ path: picked || null });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
