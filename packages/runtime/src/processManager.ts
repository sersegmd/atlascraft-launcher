import { spawn, type ChildProcess } from "node:child_process";
import { createWriteStream, promises as fs } from "node:fs";
import path from "node:path";
import { resolveLaunchDescriptor, DescriptorError } from "./descriptor.js";
import type { ResolvedCommand, ResolveContext } from "./descriptor.js";
import type { LaunchDescriptor } from "@atlascraft/shared";
import type { LaunchHistoryRepository } from "@atlascraft/database";

export interface ProcessManagerConfig {
  launchHistory: LaunchHistoryRepository;
  logsDirectory: string;
}

export interface LaunchOptions {
  version: string;
  descriptor: LaunchDescriptor;
  resolveContext: ResolveContext;
  /** Extra environment (e.g. memory settings from launcher settings). */
  extraEnv?: Record<string, string>;
}

export interface LaunchHandle {
  historyId: number;
  command: ResolvedCommand;
  process: ChildProcess;
  completion: Promise<{ exitCode: number | null; reason: string }>;
}

/**
 * Process Manager (Game Runtime Core): creates and monitors the game process.
 * Exit codes are recorded in launch history; output is captured for crash
 * diagnostics.
 */
export class ProcessManager {
  private readonly launchHistory: LaunchHistoryRepository;
  private readonly logsDirectory: string;

  constructor(config: ProcessManagerConfig) {
    this.launchHistory = config.launchHistory;
    this.logsDirectory = config.logsDirectory;
  }

  launch(options: LaunchOptions): LaunchHandle {
    const command = resolveLaunchDescriptor(options.descriptor, {
      ...options.resolveContext,
    });

    const historyId = this.launchHistory.add({
      version: options.version,
      exitCode: null,
      exitReason: null,
      runtimeType: command.runtimeType,
      runtimeDetails: command.summary,
    });

    const child = spawn(command.executable, command.args, {
      cwd: command.cwd,
      env: { ...process.env, ...command.env, ...options.extraEnv },
      stdio: ["ignore", "pipe", "pipe"],
      shell: false, // never a shell — argv array only
      detached: false,
    });

    const completion = this.monitor(child, options.version, historyId);
    return { historyId, command, process: child, completion };
  }

  private async monitor(
    child: ChildProcess,
    version: string,
    historyId: number
  ): Promise<{ exitCode: number | null; reason: string }> {
    await fs.mkdir(this.logsDirectory, { recursive: true });
    const logFile = path.join(
      this.logsDirectory,
      `launch-${version}-${Date.now()}.log`
    );
    const logStream = createWriteStream(logFile);
    child.stdout?.pipe(logStream);
    child.stderr?.pipe(logStream);

    return new Promise((resolve) => {
      child.on("error", (error) => {
        logStream.end();
        const reason = error instanceof DescriptorError ? "descriptor-error" : "spawn-error";
        this.launchHistory.complete(historyId, -1, `${reason}: ${error.message}`);
        resolve({ exitCode: null, reason: `${reason}: ${error.message}` });
      });
      child.on("exit", (code, signal) => {
        logStream.end();
        const reason = signal ? `killed-by-${signal}` : code === 0 ? "clean-exit" : "non-zero-exit";
        this.launchHistory.complete(historyId, code ?? -1, reason);
        resolve({ exitCode: code, reason });
      });
    });
  }
}
