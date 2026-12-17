import { describe, it, expect, beforeAll } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { TrustStore } from "@atlascraft/security";
import { HttpDistributionProvider } from "@atlascraft/distribution";

let server: ChildProcess;
let fixturesDir: string;
const baseUrl = "http://localhost:4572";

beforeAll(async () => {
  const root = path.resolve(__dirname, "../..");
  fixturesDir = path.join(root, "tools/mock-distribution-server/fixtures");
  await new Promise<void>((resolve, reject) => {
    const child = spawn("node", [path.join(root, "tools/mock-distribution-server/build-fixtures.mjs")]);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error("fixture build failed"))));
  });
  server = spawn("node", [path.join(root, "tools/mock-distribution-server/server.mjs")], {
    env: { ...process.env, MOCK_SERVER_PORT: "4572" },
  });
  await new Promise((resolve) => setTimeout(resolve, 800));
}, 30000);

async function makeProvider(hostPlatform: "linux" | "windows" | "macos" = "linux") {
  const dir = await mkdtemp(path.join(tmpdir(), "dist-"));
  const rootPublicKey = (await readFile(path.join(fixturesDir, "keys/root-public.b64"))).toString("utf8").trim();
  const trustStore = new TrustStore({ rootPublicKey, persistenceDirectory: dir });
  await trustStore.load();
  const keySet = JSON.parse(await readFile(path.join(fixturesDir, "keyset.json"), "utf8"));
  const accepted = await trustStore.acceptKeySet(keySet);
  const provider = new HttpDistributionProvider({
    distributionRootUrl: baseUrl,
    trustStore,
    hostPlatform,
    hostArchitecture: "x64",
  });
  return { trustStore, provider, dir, accepted };
}

describe("distribution protocol against signed mock fixtures", () => {
  it("rejects a tampered catalog signature", async () => {
    const { trustStore, dir } = await makeProvider();
    const tampered = JSON.parse(await readFile(path.join(fixturesDir, "releases/stable/releases.json"), "utf8"));
    tampered.latestVersion = "666.0.0"; // break canonical bytes without re-signing
    const result = trustStore.verifyReleaseMetadata(tampered);
    expect(result.accepted).toBe(false);
    await rm(dir, { recursive: true, force: true });
  });

  it("fetches the signed catalog and resolves the correct platform manifest", async () => {
    const { provider, dir } = await makeProvider("linux");
    const catalog = await provider.getReleaseCatalog();
    expect(catalog.gameId).toBe("atlascraft");
    expect(catalog.latestVersion).toBe("1.0.0");

    const manifest = await provider.getManifest("1.0.0", "linux", "x64");
    expect(manifest.platform).toBe("linux");
    expect(manifest.architecture).toBe("x64");
    expect(manifest.launchDescriptor.runtimeType).toBe("native");
    expect(manifest.installationLayout.executablePath).toBe("bin/atlascraft.sh");
    await rm(dir, { recursive: true, force: true });
  });

  it("rejects manifests for a different platform than requested", async () => {
    const { provider, dir } = await makeProvider("linux");
    // windows manifest fetched while host is linux → platform incompatible
    await expect(provider.getManifest("1.0.0", "windows", "x64")).rejects.toMatchObject({
      code: "PLATFORM_INCOMPATIBLE",
    });
    await rm(dir, { recursive: true, force: true });
  });
});
