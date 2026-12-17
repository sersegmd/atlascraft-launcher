import os from "node:os";
import path from "node:path";
import { promises as fs } from "node:fs";
import { LAUNCHER_VERSION, detectHostSystemInfo } from "@atlascraft/shared";
import type { AppServices } from "./appContext.js";

/** Aggregates system + application diagnostics (Diagnostics Core). */
export async function buildDiagnostics(services: AppServices) {
  const system = detectHostSystemInfo(os);
  const installations = services.installations.list();
  const launchHistory = services.launchHistory.list(20);
  const downloadHistory = services.downloads.listHistory(20);
  const failedDownloads = downloadHistory.filter((d) => d.state === "failed");

  return {
    launcherVersion: LAUNCHER_VERSION,
    protocolVersion: 1,
    system: {
      platform: system.platform,
      architecture: system.architecture,
      osRelease: system.osRelease,
      totalMemoryBytes: system.totalMemoryBytes,
      hostname: os.hostname(),
      nodeVersion: process.versions.node,
      electronVersion: process.versions.electron ?? "n/a",
    },
    paths: services.paths,
    installationVerification: installations.map((i) => ({
      version: i.version,
      status: i.status,
      installPath: i.installPath,
    })),
    downloadFailures: failedDownloads.map((d) => ({
      id: d.downloadId,
      label: d.label,
      state: d.state,
      bytesDownloaded: d.downloadedBytes,
      updatedAt: d.updatedAt,
    })),
    launchHistory,
    keySetVersion: services.trustStore.getHighestAcceptedKeySetVersion(),
  };
}

/** Writes an exportable diagnostic report into the logs directory. */
export async function exportDiagnostics(services: AppServices): Promise<{ reportPath: string }> {
  const report = await buildDiagnostics(services);
  const reportPath = path.join(
    services.paths.logsDir,
    `diagnostic-report-${Date.now()}.json`
  );
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2), "utf8");
  return { reportPath };
}
