// =============================================================================
// instrumentation.ts - code Next runs ONCE at server start.
//
// Here the background services are started (auto-watcher and settings
// auto-backup) when enabled in the config: that way they work even without
// an open tab in the browser. register() is also called for the edge runtime,
// where file watchers do not exist, so the code is imported inside a
// NEXT_RUNTIME check (as the documentation advises).
// =============================================================================

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { syncAutoIndex } = await import("./lib/watcher");
    await syncAutoIndex();
    const { syncSettingsBackup } = await import("./lib/settings-backup");
    await syncSettingsBackup();
  }
}
