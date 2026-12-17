import path from "node:path";
import {
  JavaLaunchDescriptorSchema,
  NativeLaunchDescriptorSchema,
  type LaunchDescriptor,
} from "@atlascraft/shared";

export interface ResolvedCommand {
  executable: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
  runtimeType: "java" | "native";
  /** Human-readable summary for diagnostics. */
  summary: string;
}

export interface ResolveContext {
  /** Approved roots: executable paths must resolve inside one of these. */
  approvedDirectories: string[];
  /** Java executable to use, when the descriptor is a java launch. */
  javaExecutable?: string;
  /** Installation root — relative descriptor paths resolve against it. */
  installationRoot?: string;
}

export class DescriptorError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "DescriptorError";
  }
}

function isInside(root: string, candidate: string): boolean {
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(candidate);
  return resolved === resolvedRoot || resolved.startsWith(resolvedRoot + path.sep);
}

/**
 * Resolves a validated launch descriptor into a concrete process command.
 * Security rules (spec §8):
 *  - Descriptors are structured and validated (zod schemas upstream).
 *  - Executable paths must stay within approved installation or
 *    launcher-managed runtime directories.
 *  - No shell interpolation: arguments are passed as an argv array.
 */
export function resolveLaunchDescriptor(
  descriptor: LaunchDescriptor,
  context: ResolveContext
): ResolvedCommand {
  if (descriptor.runtimeType === "java") {
    const parsed = JavaLaunchDescriptorSchema.safeParse(descriptor);
    if (!parsed.success) {
      throw new DescriptorError("Invalid java launch descriptor", "INVALID_DESCRIPTOR");
    }
    const java = parsed.data;
    if (!context.javaExecutable) {
      throw new DescriptorError("No Java runtime selected for java launch", "RUNTIME_MISSING");
    }
    if (!isInsideAny(context.approvedDirectories, context.javaExecutable)) {
      throw new DescriptorError(
        "Java executable is outside approved directories",
        "UNAPPROVED_PATH"
      );
    }
    // JVM args (native library path prepended unless already set), classpath,
    // main class, then application arguments — no shell interpolation.
    const orderedArgs = [
      ...java.jvmArguments.filter((a) => a.startsWith("-Djava.library.path")).length > 0
        ? java.jvmArguments
        : java.nativeLibraryPaths.length > 0
          ? [`-Djava.library.path=${java.nativeLibraryPaths.join(path.delimiter)}`, ...java.jvmArguments]
          : java.jvmArguments,
      "-cp",
      java.classpath.join(path.delimiter),
      java.mainClass,
      ...java.applicationArguments,
    ];
    return {
      executable: context.javaExecutable,
      args: orderedArgs,
      cwd: path.resolve(java.workingDirectory),
      env: {},
      runtimeType: "java",
      summary: `java ${orderedArgs.join(" ")}`.slice(0, 500),
    };
  }

  const parsed = NativeLaunchDescriptorSchema.safeParse(descriptor);
  if (!parsed.success) {
    throw new DescriptorError("Invalid native launch descriptor", "INVALID_DESCRIPTOR");
  }
  const native = parsed.data;
  const base = context.installationRoot ?? process.cwd();
  const executable = path.resolve(base, native.executablePath);
  if (!isInsideAny(context.approvedDirectories, executable)) {
    throw new DescriptorError(
      `Executable ${native.executablePath} is outside approved directories`,
      "UNAPPROVED_PATH"
    );
  }
  return {
    executable,
    args: native.applicationArguments,
    cwd: path.resolve(native.workingDirectory),
    env: native.environment,
    runtimeType: "native",
    summary: `${executable} ${native.applicationArguments.join(" ")}`.slice(0, 500),
  };
}

function isInsideAny(roots: string[], candidate: string): boolean {
  return roots.some((root) => isInside(root, candidate));
}
