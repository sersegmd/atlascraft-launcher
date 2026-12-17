import { describe, it, expect } from "vitest";
import { resolveLaunchDescriptor, DescriptorError } from "@atlascraft/runtime";

const installationsDir = "/data/AtlasCraft/installations";
const runtimesDir = "/data/AtlasCraft/runtimes";

const nativeDescriptor = {
  runtimeType: "native" as const,
  executablePath: "bin/atlascraft.sh",
  applicationArguments: ["--fullscreen"],
  environment: { GAME_MODE: "max" },
  workingDirectory: "/data/AtlasCraft/installations/1.0.0",
  requiredDependencies: [],
};

describe("launch descriptor resolution", () => {
  it("resolves a native descriptor inside approved directories", () => {
    const command = resolveLaunchDescriptor(nativeDescriptor, {
      approvedDirectories: [installationsDir, runtimesDir],
      installationRoot: installationsDir + "/1.0.0",
    });
    expect(command.executable).toBe("/data/AtlasCraft/installations/1.0.0/bin/atlascraft.sh");
    expect(command.args).toEqual(["--fullscreen"]);
    expect(command.runtimeType).toBe("native");
  });

  it("rejects executables outside approved directories", () => {
    expect(() =>
      resolveLaunchDescriptor(
        { ...nativeDescriptor, executablePath: "/usr/bin/evil" },
        { approvedDirectories: [installationsDir, runtimesDir] }
      )
    ).toThrow(DescriptorError);
  });

  it("resolves a java descriptor with the managed runtime", () => {
    const javaDescriptor = {
      runtimeType: "java" as const,
      javaMajorVersion: 17,
      mainClass: "com.atlascraft.Main",
      classpath: ["libs/game.jar"],
      nativeLibraryPaths: ["libs/natives"],
      jvmArguments: ["-Xmx2G"],
      applicationArguments: ["--demo"],
      workingDirectory: "/data/AtlasCraft/installations/1.0.0",
      allowSystemJava: false,
    };
    const command = resolveLaunchDescriptor(javaDescriptor, {
      approvedDirectories: [installationsDir, runtimesDir],
      javaExecutable: "/data/AtlasCraft/runtimes/temurin-java-17/bin/java",
    });
    expect(command.executable).toBe("/data/AtlasCraft/runtimes/temurin-java-17/bin/java");
    expect(command.args).toContain("-cp");
    expect(command.args).toContain("com.atlascraft.Main");
    expect(command.args.some((a) => a.startsWith("-Djava.library.path="))).toBe(true);
  });

  it("requires a java executable for java descriptors", () => {
    expect(() =>
      resolveLaunchDescriptor(
        {
          runtimeType: "java",
          javaMajorVersion: 17,
          mainClass: "Main",
          classpath: [],
          nativeLibraryPaths: [],
          jvmArguments: [],
          applicationArguments: [],
          workingDirectory: installationsDir,
          allowSystemJava: false,
        },
        { approvedDirectories: [installationsDir] }
      )
    ).toThrow(DescriptorError);
  });
});
