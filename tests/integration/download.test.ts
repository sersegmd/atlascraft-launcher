import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, mkdir, writeFile, readFile, stat, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { HttpDownloader } from "@atlascraft/installer";
import type { DownloadStateRecord } from "@atlascraft/shared";

let server: ChildProcess;
let baseUrl = "http://localhost:4571";
let packageUrl = `${baseUrl}/packages/atlascraft-1.0.0.zip`;
let fixturesDir: string;

beforeAll(async () => {
  // Build fixtures, then start the mock server on a dedicated port.
  const root = path.resolve(__dirname, "../..");
  fixturesDir = path.join(root, "tools/mock-distribution-server/fixtures");
  await new Promise<void>((resolve, reject) => {
    const child = spawn("node", [path.join(root, "tools/mock-distribution-server/build-fixtures.mjs")]);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error("fixture build failed"))));
  });

  server = spawn("node", [path.join(root, "tools/mock-distribution-server/server.mjs")], {
    env: { ...process.env, MOCK_SERVER_PORT: "4571" },
  });
  await new Promise((resolve) => setTimeout(resolve, 800));
}, 30000);

afterAll(async () => {
  server?.kill();
});

describe("resumable downloads against the mock server", () => {
  it("downloads the full artifact and completes integrity checks", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "dl-"));
    const dest = path.join(dir, "package.zip");
    const downloader = new HttpDownloader();
    const { bytesDownloaded, resumed } = await downloader.download(
      { downloadId: "d1", label: "test", url: packageUrl, destinationPath: dest },
      () => {}
    );
    expect(resumed).toBe(false);
    const expected = await readFile(path.join(fixturesDir, "packages/atlascraft-1.0.0.zip"));
    expect(bytesDownloaded).toBe(expected.length);
    const sha = createHash("sha256").update(expected).digest("hex");
    expect(sha).toBe(createHash("sha256").update(await readFile(dest)).digest("hex"));
    await rm(dir, { recursive: true, force: true });
  });

  it("resumes from a partial file using an HTTP 206 range response", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "dl-"));
    const dest = path.join(dir, "package.zip");
    const partial = `${dest}.partial`;
    const expected = await readFile(path.join(fixturesDir, "packages/atlascraft-1.0.0.zip"));

    // Simulate an interrupted download: first 10 bytes on disk (the mock
    // package is small), no ETag (server file stable).
    await writeFile(partial, expected.subarray(0, 10));

    // Fetch server-side ETag for the validator.
    const headResponse = await fetch(packageUrl);
    const etag = headResponse.headers.get("etag");
    await headResponse.body?.cancel();

    const record: DownloadStateRecord = {
      downloadId: "d2",
      label: "test",
      artifactUrl: packageUrl,
      destinationPath: dest,
      expectedSizeBytes: expected.length,
      expectedSha256: null,
      downloadedBytes: 10,
      etag,
      lastModified: null,
      partialFilePath: partial,
      state: "paused",
      updatedAt: new Date().toISOString(),
    };

    const downloader = new HttpDownloader();
    const { bytesDownloaded, resumed } = await downloader.download(
      { downloadId: "d2", label: "test", url: packageUrl, destinationPath: dest },
      () => {},
      record
    );
    expect(resumed).toBe(true);
    expect(bytesDownloaded).toBe(expected.length);
    expect(createHash("sha256").update(await readFile(dest)).digest("hex")).toBe(
      createHash("sha256").update(expected).digest("hex")
    );
    await rm(dir, { recursive: true, force: true });
  });

  it("restarts from zero when the validator no longer matches (changed artifact)", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "dl-"));
    const dest = path.join(dir, "package.zip");
    const partial = `${dest}.partial`;
    const expected = await readFile(path.join(fixturesDir, "packages/atlascraft-1.0.0.zip"));
    await writeFile(partial, expected.subarray(0, 10));

    const record: DownloadStateRecord = {
      downloadId: "d3",
      label: "test",
      artifactUrl: packageUrl,
      destinationPath: dest,
      expectedSizeBytes: expected.length,
      expectedSha256: null,
      downloadedBytes: 10,
      etag: '"stale-etag-that-will-not-match"',
      lastModified: null,
      partialFilePath: partial,
      state: "paused",
      updatedAt: new Date().toISOString(),
    };

    const downloader = new HttpDownloader();
    const { bytesDownloaded, resumed } = await downloader.download(
      { downloadId: "d3", label: "test", url: packageUrl, destinationPath: dest },
      () => {},
      record
    );
    expect(resumed).toBe(false);
    expect(bytesDownloaded).toBe(expected.length);
    await rm(dir, { recursive: true, force: true });
  });
});
