/**
 * Generates the mock distribution fixture tree with real Ed25519 signatures:
 *   releases/stable/releases.json           (catalog, signed by release key)
 *   releases/stable/1.0.0/{os}/{arch}.json  (manifests, signed)
 *   keyset.json                             (signed by root key)
 *   packages/atlascraft-1.0.0.zip           (test game package)
 *   runtimes/catalog.json                   (Java runtime descriptors)
 *   launcher-releases/releases.json         (launcher self-update catalog)
 *   launcher-config.json                    (dev root public key config)
 *
 * Private keys are written to fixtures/keys/ for local test tooling ONLY —
 * they must never be shipped with the launcher.
 */
import { generateKeyPairSync, sign as cryptoSign, createPrivateKey, createHash } from "node:crypto";
import { mkdir, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildZip } from "./lib/zip.mjs";

const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");

/** Canonical JSON identical to packages/security canonical.ts. */
function canonical(value) {
  if (value === null || ["number", "boolean", "string"].includes(typeof value)) {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
}

function generateKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    publicKey: publicKey.export({ type: "spki", format: "der" }).toString("base64"),
    privateKey: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"),
  };
}

function sign(privateKeyB64, metadata) {
  const data = Buffer.from(canonical(metadata), "utf8");
  const keyObject = createPrivateKey({
    key: Buffer.from(privateKeyB64, "base64"),
    format: "der",
    type: "pkcs8",
  });
  return cryptoSign(null, data, keyObject).toString("base64");
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

async function main() {
  await rm(fixturesDir, { recursive: true, force: true });
  await mkdir(path.join(fixturesDir, "keys"), { recursive: true });

  // --- keys ---
  const root = generateKeyPair();
  const release = generateKeyPair();
  await writeFile(path.join(fixturesDir, "keys/root-private.b64"), root.privateKey);
  await writeFile(path.join(fixturesDir, "keys/root-public.b64"), root.publicKey);
  await writeFile(path.join(fixturesDir, "keys/release-private.b64"), release.privateKey);
  await writeFile(path.join(fixturesDir, "keys/release-public.b64"), release.publicKey);

  const releaseKeyId = `ed25519-${createHash("sha256").update(release.publicKey, "utf8").digest("hex").slice(0, 16)}`;

  // --- key set (root-signed) ---
  const keySet = {
    schemaVersion: 1,
    keySetVersion: 1,
    keys: [
      {
        keyId: releaseKeyId,
        algorithm: "Ed25519",
        publicKey: release.publicKey,
        status: "active",
        validFrom: "2026-01-01T00:00:00Z",
      },
    ],
    revokedKeys: [],
    expiresAt: "2030-01-01T00:00:00Z",
  };
  await writeFile(
    path.join(fixturesDir, "keyset.json"),
    JSON.stringify({ ...keySet, signature: sign(root.privateKey, keySet) }, null, 2)
  );

  // --- game package ---
  const gameZip = buildZip([
    { name: "bin/", data: "" },
    { name: "bin/atlascraft.sh", data: "#!/bin/sh\necho \"AtlasCraft 1.0.0 running (mock)\"\nsleep 1\necho \"AtlasCraft exiting cleanly\"\n" },
    { name: "data/game.json", data: JSON.stringify({ name: "AtlasCraft", version: "1.0.0" }, null, 2) },
    { name: "data/worlds/README.txt", data: "Worlds live in user-data, never inside packages.\n" },
  ]);
  await mkdir(path.join(fixturesDir, "packages"), { recursive: true });
  await writeFile(path.join(fixturesDir, "packages/atlascraft-1.0.0.zip"), gameZip);

  const packageSha256 = sha256(gameZip);
  const packageSize = gameZip.length;

  // --- manifests per platform/arch ---
  const platforms = ["windows", "linux", "macos"];
  const architectures = ["x64", "arm64"];
  for (const platform of platforms) {
    for (const architecture of architectures) {
      const manifest = {
        schemaVersion: 1,
        gameId: "atlascraft",
        version: "1.0.0",
        channel: "stable",
        platform,
        architecture,
        packageUrl: `http://localhost:4567/packages/atlascraft-1.0.0.zip`,
        packageSizeBytes: packageSize,
        packageSha256,
        minimumLauncherVersion: "1.0.0",
        installationLayout: {
          root: ".",
          executablePath: "bin/atlascraft.sh",
          requiredPaths: ["data/game.json"],
        },
        launchDescriptor: {
          runtimeType: "native",
          executablePath: "bin/atlascraft.sh",
          applicationArguments: [],
          environment: {},
          workingDirectory: "__INSTALL_DIR__",
          requiredDependencies: [],
        },
        releaseDate: "2026-01-01T00:00:00Z",
        releaseNotes: "Initial AtlasCraft release (mock fixture).",
      };
      // signingKeyId travels with the metadata but is excluded from the
      // canonical signed bytes (the launcher strips it before verifying).
      const manifestWithSig = {
        ...manifest,
        signingKeyId: releaseKeyId,
        signature: sign(release.privateKey, manifest),
      };
      const dir = path.join(fixturesDir, "releases/stable/1.0.0", platform);
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, `${architecture}.json`), JSON.stringify(manifestWithSig, null, 2));
    }
  }

  // --- catalog ---
  const catalog = {
    gameId: "atlascraft",
    channel: "stable",
    latestVersion: "1.0.0",
    version: 1,
    releases: [
      {
        version: "1.0.0",
        releaseDate: "2026-01-01T00:00:00Z",
        releaseNotes: "Initial AtlasCraft release (mock fixture).",
        manifestPathTemplate: "releases/stable/{version}/{platform}/{architecture}.json",
      },
    ],
  };
  await mkdir(path.join(fixturesDir, "releases/stable"), { recursive: true });
  await writeFile(
    path.join(fixturesDir, "releases/stable/releases.json"),
    JSON.stringify(
      { ...catalog, signingKeyId: releaseKeyId, signature: sign(release.privateKey, catalog) },
      null,
      2
    )
  );

  // --- runtime catalog (Java 17 descriptor pinned to the local fixture) ---
  const javaZip = buildZip([
    { name: "bin/java", data: "#!/bin/sh\necho \"mock java 17\"\n" },
    { name: "release", data: "JAVA_VERSION=17\n" },
  ]);
  await writeFile(path.join(fixturesDir, "packages/mockjava17.zip"), javaZip);
  const runtimeCatalog = {
    runtimes: [
      {
        vendor: "MockTemurin",
        runtimeVersion: "17.0.9",
        javaMajorVersion: 17,
        platform: "linux",
        architecture: "x64",
        packageUrl: "http://localhost:4567/packages/mockjava17.zip",
        packageSizeBytes: javaZip.length,
        packageSha256: sha256(javaZip),
        publisherTrust: { kind: "sha256-pinned", reference: sha256(javaZip) },
        installationLayout: { javaExecutablePath: "bin/java" },
      },
    ],
  };
  await mkdir(path.join(fixturesDir, "runtimes"), { recursive: true });
  await writeFile(path.join(fixturesDir, "runtimes/catalog.json"), JSON.stringify(runtimeCatalog, null, 2));

  // --- launcher self-update catalog (same version → no update available) ---
  const launcherCatalog = {
    launcherId: "atlascraft-launcher",
    latestVersion: "1.0.0",
    version: 1,
    releases: [
      {
        version: "1.0.0",
        releaseDate: "2026-01-01T00:00:00Z",
        releaseNotes: "Initial launcher release.",
        manifestPathTemplate: "launcher-releases/{version}/{platform}/{architecture}.json",
      },
    ],
  };
  await mkdir(path.join(fixturesDir, "launcher-releases"), { recursive: true });
  await writeFile(path.join(fixturesDir, "launcher-releases/releases.json"), JSON.stringify(launcherCatalog, null, 2));

  // --- dev launcher config (root public key + distribution root) ---
  await writeFile(
    path.join(fixturesDir, "launcher-config.json"),
    JSON.stringify(
      {
        rootPublicKey: root.publicKey,
        distributionRootUrl: "http://localhost:4567",
      },
      null,
      2
    )
  );

  console.log(`fixtures written to ${fixturesDir}`);
  console.log(`release key id: ${releaseKeyId}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
