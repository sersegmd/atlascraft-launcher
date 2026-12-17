import { spawn } from "node:child_process";
import path from "node:path";
import { promises as fs } from "node:fs";

/** Creates a zip archive of a world folder (backup). */
export async function createArchive(
  worldFolderPath: string,
  backupsDirectory: string,
  worldName: string
): Promise<string> {
  await fs.access(worldFolderPath);
  await fs.mkdir(backupsDirectory, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const archivePath = path.join(backupsDirectory, `${worldName}-${stamp}.zip`);

  // Use platform zip via a controlled child process (no renderer input paths).
  const platform = process.platform;
  if (platform === "win32") {
    await run("powershell.exe", [
      "-NoProfile",
      "-Command",
      `Compress-Archive -Path '${worldFolderPath}\\*' -DestinationPath '${archivePath}' -Force`,
    ]);
  } else {
    const prevCwd = process.cwd();
    process.chdir(worldFolderPath);
    try {
      await run("zip", ["-r", "-q", archivePath, "."]);
    } finally {
      process.chdir(prevCwd);
    }
  }
  return archivePath;
}

/** Restores the newest backup archive of a world into its folder. */
export async function restoreLatestArchive(
  backupsDirectory: string,
  worldsDirectory: string,
  worldName: string
): Promise<boolean> {
  const entries = (await fs.readdir(backupsDirectory))
    .filter((f) => f.startsWith(`${worldName}-`) && f.endsWith(".zip"))
    .sort()
    .reverse();
  const latest = entries[0];
  if (!latest) return false;

  const worldFolder = path.join(worldsDirectory, worldName);
  await fs.mkdir(worldFolder, { recursive: true });
  const archivePath = path.join(backupsDirectory, latest);

  const platform = process.platform;
  if (platform === "win32") {
    await run("powershell.exe", [
      "-NoProfile",
      "-Command",
      `Expand-Archive -Path '${archivePath}' -DestinationPath '${worldFolder}' -Force`,
    ]);
  } else {
    await run("unzip", ["-o", "-q", archivePath, "-d", worldFolder]);
  }
  return true;
}

function run(command: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { shell: false, stdio: "ignore" });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited ${code}`))));
  });
}
