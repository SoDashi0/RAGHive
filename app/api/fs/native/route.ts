// =============================================================================
// app/api/fs/native/route.ts - the normal Windows Explorer dialog for picking a path.
//
// POST { type: "folder" | "file" } -> { path } (null if the user closed it)
//
// Why: a browser does not expose a folder's full path to a web page (that is a
// security boundary), while the console runs on the SAME machine as the user.
// So the server itself shows a Windows Forms dialog and returns the real path.
// The in-app folder browser (/api/fs) stays for the other places.
//
// Note: the dialog appears on top (TopMost) and waits up to 5 minutes.
// =============================================================================

import { NextResponse } from "next/server";
import { t } from "@/lib/i18n";
import { execFile } from "child_process";
import { promisify } from "util";

const run = promisify(execFile);

export const dynamic = "force-dynamic";

/** Owner form: keeps the dialog above other windows, without extra buttons. */
const OWNER_FORM = `
# Non-ASCII in the picked path: powershell writes in the console encoding (cp866),
# while the server reads stdout as UTF-8. So force the output to UTF-8.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.WindowState = 'Minimized'
`;

const FOLDER_SCRIPT = `${OWNER_FORM}
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = 'Pick a folder to index'
$dialog.ShowNewFolderButton = $false
if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dialog.SelectedPath }
$owner.Dispose()
`;

const FILE_SCRIPT = `${OWNER_FORM}
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Title = 'Pick a file to index'
$dialog.Filter = 'All files (*.*)|*.*'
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
    // powershell.exe (Windows PowerShell 5.1) with -STA: WinForms requires STA.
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
