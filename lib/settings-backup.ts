// =============================================================================
// lib/settings-backup.ts - scheduled backup of the settings file.
//
// Every N hours/days a copy of data/config.json is written to the chosen folder:
//   raghive-settings-YYYYMMDD-HHmmss.json
// WARNING: this is a full copy of the settings, including API keys - the UI
// warns about it and the file should be kept safe.
//
// Works like auto-indexing: state lives on globalThis, the timer runs while the
// app is running, and syncSettingsBackup() restarts it when the config changes.
// =============================================================================

import { promises as fs } from "fs";
import path from "path";
import { AppConfig } from "./types";
import { loadConfig } from "./config";

interface BackupState {
  timer?: NodeJS.Timeout;
  intervalMs: number;
  nextRunAt?: string;
  lastSavedAt?: string;
  lastFile?: string;
  error?: string;
}

/** Public auto-backup status for the UI. */
export interface SettingsBackupStatus {
  enabled: boolean;
  intervalMs: number;
  nextRunAt?: string;
  lastSavedAt?: string;
  lastFile?: string;
  error?: string;
}

function getState(): BackupState {
  const g = globalThis as typeof globalThis & { __ragSettingsBackup?: BackupState };
  if (!g.__ragSettingsBackup) g.__ragSettingsBackup = { intervalMs: 0 };
  return g.__ragSettingsBackup;
}

export function getSettingsBackupStatus(): SettingsBackupStatus {
  const s = getState();
  return {
    enabled: Boolean(s.timer),
    intervalMs: s.intervalMs,
    nextRunAt: s.nextRunAt,
    lastSavedAt: s.lastSavedAt,
    lastFile: s.lastFile,
    error: s.error,
  };
}

/** Copy file name with date and time. */
export function backupFileName(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `raghive-settings-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}.json`
  );
}

/** Save a settings copy into a folder (created if needed). */
export async function saveSettingsBackup(dir: string): Promise<string> {
  const target = path.resolve(dir);
  await fs.mkdir(target, { recursive: true });
  const config = await loadConfig();
  const file = path.join(target, backupFileName());
  await fs.writeFile(file, JSON.stringify(config, null, 2), "utf-8");
  const s = getState();
  s.lastSavedAt = new Date().toISOString();
  s.lastFile = file;
  s.error = undefined;
  return file;
}

/** Stop the auto-backup timer. */
export function stopSettingsBackup(): void {
  const s = getState();
  if (s.timer) clearInterval(s.timer);
  s.timer = undefined;
  s.intervalMs = 0;
  s.nextRunAt = undefined;
}

/** Align auto-backup with the current config (app start and settings changes). */
export async function syncSettingsBackup(config?: AppConfig): Promise<void> {
  const cfg = config ?? (await loadConfig());
  stopSettingsBackup();
  const s = getState();
  s.error = undefined;
  if (!cfg.backup.enabled || !cfg.backup.path) return;

  const factor = cfg.backup.unit === "days" ? 86_400_000 : 3_600_000;
  const intervalMs = Math.max(5 * 60_000, Math.round((cfg.backup.every || 1) * factor));
  s.intervalMs = intervalMs;
  const arm = () => {
    s.nextRunAt = new Date(Date.now() + intervalMs).toISOString();
  };
  arm();
  s.timer = setInterval(() => {
    arm();
    void saveSettingsBackup(cfg.backup.path).catch((err: Error) => {
      s.error = err.message;
    });
  }, intervalMs);
}
