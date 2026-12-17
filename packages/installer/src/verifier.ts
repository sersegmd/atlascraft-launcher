import { createHash, type Hash } from "node:crypto";
import { createReadStream, promises as fs } from "node:fs";

export interface IntegrityResult {
  valid: boolean;
  reason?: string;
}

export async function computeSha256(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  await pipelineFile(filePath, hash);
  return hash.digest("hex");
}

export async function getFileSize(filePath: string): Promise<number> {
  const stat = await fs.stat(filePath);
  return stat.size;
}

/** Verifies package size and SHA-256 checksum before installation. */
export async function verifyPackageIntegrity(
  filePath: string,
  expectedSha256: string,
  expectedSizeBytes?: number
): Promise<IntegrityResult> {
  if (expectedSizeBytes !== undefined) {
    const size = await getFileSize(filePath);
    if (size !== expectedSizeBytes) {
      return { valid: false, reason: `Size mismatch: got ${size}, expected ${expectedSizeBytes}` };
    }
  }
  const actual = await computeSha256(filePath);
  if (actual.toLowerCase() !== expectedSha256.toLowerCase()) {
    return { valid: false, reason: "SHA-256 checksum mismatch" };
  }
  return { valid: true };
}

/** Checks available disk space at a path. */
export async function hasEnoughDiskSpace(
  targetPath: string,
  requiredBytes: number,
  statfsFn: (path: string) => Promise<{ bavail: number; bsize: number }>
): Promise<boolean> {
  try {
    const stats = await statfsFn(targetPath);
    return stats.bavail * stats.bsize >= requiredBytes;
  } catch {
    // Unknown filesystem state — treat as insufficient until verified.
    return false;
  }
}

async function pipelineFile(filePath: string, hash: Hash): Promise<void> {
  return new Promise((resolve, reject) => {
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", resolve);
  });
}
