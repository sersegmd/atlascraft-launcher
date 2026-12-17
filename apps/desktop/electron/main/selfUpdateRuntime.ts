import type { SelfUpdateManager, SelfUpdateConfig } from "./selfUpdate.js";

let instance: SelfUpdateManager | null = null;

/** Initialized once during app startup with resolved paths and settings. */
export function initSelfUpdate(create: (config: SelfUpdateConfig) => SelfUpdateManager, config: SelfUpdateConfig): void {
  instance = create(config);
}

export function getSelfUpdateManager(): SelfUpdateManager {
  if (!instance) {
    throw new Error("SelfUpdateManager not initialized");
  }
  return instance;
}
