import { describe, it, expect } from "vitest";
import { buildZip } from "../../tools/mock-distribution-server/lib/zip.mjs";
import { writeFile, mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { extractArchiveSafely, verifyPackageIntegrity } from "@atlascraft/installer";

async function tempDir(prefix: string): Promise<string> {
  return mkdtemp(path.join(tmpdir(), prefix));
}

describe("package integrity", () => {
  it("verifies size and SHA-256", async () => {
    const dir = await tempDir("pkg-");
    const file = path.join(dir, "package.bin");
    const data = Buffer.from("atlascraft package payload");
    await writeFile(file, data);
    const sha = createHash("sha256").update(data).digest("hex");
    const result = await verifyPackageIntegrity(file, sha, data.length);
    expect(result.valid).toBe(true);

    const wrongSha = await verifyPackageIntegrity(file, "0".repeat(64), data.length);
    expect(wrongSha.valid).toBe(false);

    const wrongSize = await verifyPackageIntegrity(file, sha, data.length + 1);
    expect(wrongSize.valid).toBe(false);
    await rm(dir, { recursive: true, force: true });
  });
});

describe("safe archive extraction", () => {
  const limits = { maxTotalBytes: 1024 * 1024, maxEntries: 1000 };

  it("extracts a normal archive", async () => {
    const dir = await tempDir("zip-");
    const zipPath = path.join(dir, "ok.zip");
    await writeFile(
      zipPath,
      buildZip([
        { name: "bin/", data: "" },
        { name: "bin/game.sh", data: "#!/bin/sh\necho ok\n" },
        { name: "data/game.json", data: "{}" },
      ])
    );
    const dest = path.join(dir, "out");
    const result = await extractArchiveSafely(zipPath, dest, limits);
    expect(result.entriesExtracted).toBe(3);
    const content = await readFile(path.join(dest, "bin/game.sh"), "utf8");
    expect(content).toContain("echo ok");
    await rm(dir, { recursive: true, force: true });
  });

  it("rejects path traversal entries", async () => {
    const dir = await tempDir("zip-");
    const zipPath = path.join(dir, "evil.zip");
    await writeFile(
      zipPath,
      buildZip([{ name: "../../escape.txt", data: "owned" }])
    );
    const dest = path.join(dir, "out");
    await mkdir(dest, { recursive: true });
    await expect(extractArchiveSafely(zipPath, dest, limits)).rejects.toMatchObject({
      code: "PATH_TRAVERSAL",
    });
    await rm(dir, { recursive: true, force: true });
  });

  it("rejects absolute path entries", async () => {
    const dir = await tempDir("zip-");
    const zipPath = path.join(dir, "evil2.zip");
    await writeFile(zipPath, buildZip([{ name: "/etc/owned.txt", data: "x" }]));
    const dest = path.join(dir, "out");
    await mkdir(dest, { recursive: true });
    await expect(extractArchiveSafely(zipPath, dest, limits)).rejects.toMatchObject({
      code: "PATH_TRAVERSAL",
    });
    await rm(dir, { recursive: true, force: true });
  });

  it("enforces the entry-count budget", async () => {
    const dir = await tempDir("zip-");
    const zipPath = path.join(dir, "many.zip");
    const files = Array.from({ length: 5 }, (_, i) => ({ name: `f${i}.txt`, data: "x" }));
    await writeFile(zipPath, buildZip(files));
    const dest = path.join(dir, "out");
    await mkdir(dest, { recursive: true });
    await expect(
      extractArchiveSafely(zipPath, dest, { ...limits, maxEntries: 2 })
    ).rejects.toMatchObject({ code: "ENTRY_BUDGET_EXCEEDED" });
    await rm(dir, { recursive: true, force: true });
  });

  it("enforces the size budget", async () => {
    const dir = await tempDir("zip-");
    const zipPath = path.join(dir, "big.zip");
    await writeFile(zipPath, buildZip([{ name: "big.bin", data: Buffer.alloc(2048) }]));
    const dest = path.join(dir, "out");
    await mkdir(dest, { recursive: true });
    await expect(
      extractArchiveSafely(zipPath, dest, { ...limits, maxTotalBytes: 1024 })
    ).rejects.toMatchObject({ code: "SIZE_BUDGET_EXCEEDED" });
    await rm(dir, { recursive: true, force: true });
  });
});
