import { ipcMain, BrowserWindow } from "electron";
import { z } from "zod";
import { IPC } from "./ipc-channels.js";
import type { AppServices } from "./appContext.js";
import { LAUNCHER_VERSION } from "@atlascraft/shared";

/**
 * IPC gateway: one handler per allowlisted channel (spec §12).
 * All inputs are zod-validated before reaching core services; the renderer
 * can never invoke shell commands or touch the filesystem directly.
 */
export async function registerIpcHandlers(services: AppServices, getWindow: () => BrowserWindow | null): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handle = (channel: string, schema: z.ZodTypeAny, fn: (input: any) => unknown) => {
    ipcMain.handle(channel, async (_event, payload: unknown) => {
      const parsed = schema.safeParse(payload ?? {});
      if (!parsed.success) {
        return { ok: false, error: `Invalid input: ${parsed.error.issues[0]?.message}` };
      }
      try {
        const result = await fn(parsed.data);
        return { ok: true, result };
      } catch (error) {
        return { ok: false, error: (error as Error).message };
      }
    });
  };

  /* ------------------------------ App state ------------------------------ */
  handle(IPC.appGetState, z.object({}).passthrough(), async () => {
    const installed = services.installations.list();
    const cachedCatalog = services.settings.get("cachedCatalog");
    const catalog = cachedCatalog ? JSON.parse(cachedCatalog) : null;
    return {
      launcherVersion: LAUNCHER_VERSION,
      connectionStatus: catalog ? "online" : "offline",
      installedVersions: installed.map((i) => i.version),
      activeVersion: installed.find((i) => i.status === "installed")?.version ?? null,
      latestAvailableVersion: catalog?.latestVersion ?? null,
      releaseNotes: catalog?.releases?.at(-1)?.releaseNotes ?? "",
    };
  });

  handle(IPC.catalogRefresh, z.object({}).passthrough(), async () => {
    const catalog = await services.provider.getReleaseCatalog();
    services.settings.set("cachedCatalog", JSON.stringify(catalog));
    return { latestVersion: catalog.latestVersion, releases: catalog.releases };
  });

  /* ----------------------------- Versions -------------------------------- */
  handle(IPC.installVersion, z.object({ version: z.string().min(1) }), async ({ version }) => {
    const window = getWindow();
    const outcome = await services.installer.install(version, (progress) => {
      window?.webContents.send(IPC.downloadProgress, progress);
    });
    return outcome;
  });

  handle(IPC.launchVersion, z.object({ version: z.string().min(1) }), async ({ version }) => {
    const manifestJson = services.installations.getManifestJson(version);
    if (!manifestJson) throw new Error(`Version ${version} is not installed`);
    const manifest = JSON.parse(manifestJson);
    const installRecord = services.installations.list().find((i) => i.version === version);
    if (!installRecord) throw new Error(`Version ${version} has no installation record`);

    let javaExecutable: string | undefined;
    if (manifest.launchDescriptor.runtimeType === "java") {
      const selection = await services.runtimeManager.ensureRuntime(
        manifest.launchDescriptor.javaMajorVersion
      );
      javaExecutable = selection.javaExecutablePath;
    }

    const handle = services.processManager.launch({
      version,
      descriptor: manifest.launchDescriptor,
      resolveContext: {
        approvedDirectories: [services.paths.installationsDir, services.paths.runtimesDir],
        installationRoot: installRecord.installPath,
        javaExecutable,
      },
    });
    handle.completion.then((result) => {
      getWindow()?.webContents.send(IPC.gameExited, { version, ...result });
    });
    return { started: true, command: handle.command.summary };
  });

  handle(IPC.removeVersion, z.object({ version: z.string().min(1) }), async ({ version }) => {
    await services.installer.removeInstallation(version);
    return { removed: version };
  });

  /* ------------------------------ Worlds --------------------------------- */
  handle(IPC.listWorlds, z.object({}).passthrough(), async () => services.worlds.list());

  handle(IPC.openWorldFolder, z.object({ name: z.string().min(1) }), ({ name }) => {
    const world = services.worlds.list().find((w) => w.name === name);
    if (!world) throw new Error(`World ${name} not found`);
    // Only opening a registered world folder — no arbitrary path exposure.
    return { folderPath: world.folderPath };
  });

  handle(IPC.backupWorld, z.object({ name: z.string().min(1) }), async ({ name }) => {
    const world = services.worlds.list().find((w) => w.name === name);
    if (!world) throw new Error(`World ${name} not found`);
    const { createArchive } = await import("./worldArchives.js");
    const backupPath = await createArchive(world.folderPath, services.paths.backupsDir, name);
    const { getFileSize } = await import("@atlascraft/installer");
    const sizeBytes = await getFileSize(backupPath);
    return { backupPath, sizeBytes };
  });

  handle(IPC.restoreWorld, z.object({ name: z.string().min(1) }), async ({ name }) => {
    const { restoreLatestArchive } = await import("./worldArchives.js");
    const restored = await restoreLatestArchive(services.paths.backupsDir, services.paths.worldsDir, name);
    return { restored };
  });

  /* ----------------------------- Downloads ------------------------------- */
  handle(IPC.listDownloads, z.object({}).passthrough(), async () => services.downloads.listHistory());
  handle(IPC.pauseDownload, z.object({ downloadId: z.string().min(1) }), async ({ downloadId }) => {
    services.downloads.setState(downloadId, "paused");
    return { downloadId, state: "paused" };
  });
  handle(IPC.resumeDownload, z.object({ downloadId: z.string().min(1) }), async ({ downloadId }) => {
    const record = services.downloads.get(downloadId);
    if (!record) throw new Error(`Unknown download ${downloadId}`);
    services.downloads.setState(downloadId, "downloading");
    return { downloadId, state: "downloading" };
  });
  handle(IPC.retryDownload, z.object({ downloadId: z.string().min(1) }), async ({ downloadId }) => {
    services.downloads.setState(downloadId, "queued");
    return { downloadId, state: "queued" };
  });

  /* ----------------------------- Settings -------------------------------- */
  handle(IPC.getSettings, z.object({}).passthrough(), async () => services.settings.getAll());
  handle(
    IPC.setSetting,
    z.object({ key: z.string().min(1).max(128), value: z.string().max(4096) }),
    ({ key, value }) => {
      services.settings.set(key, value);
      return { key, value };
    }
  );

  /* ---------------------------- Diagnostics ------------------------------ */
  handle(IPC.getDiagnostics, z.object({}).passthrough(), async () => {
    const { buildDiagnostics } = await import("./diagnostics.js");
    return buildDiagnostics(services);
  });

  handle(IPC.exportDiagnostics, z.object({}).passthrough(), async () => {
    const { exportDiagnostics } = await import("./diagnostics.js");
    return exportDiagnostics(services);
  });

  /* --------------------------- Launcher update ---------------------------- */
  const { getSelfUpdateManager } = await import("./selfUpdateRuntime.js");
  handle(IPC.checkLauncherUpdate, z.object({}).passthrough(), async () => {
    return getSelfUpdateManager().checkForUpdate();
  });
  handle(IPC.performLauncherUpdate, z.object({}).passthrough(), async () => {
    const path = await getSelfUpdateManager().downloadUpdate();
    return { staged: path };
  });
}
