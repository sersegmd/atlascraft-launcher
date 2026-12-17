import path from "node:path";
import { promises as fs } from "node:fs";
import { pipeline } from "node:stream/promises";
import { createWriteStream } from "node:fs";
import yauzl from "yauzl";

export interface ExtractionOptions {
  /** Hard cap on total uncompressed bytes (unexpected extraction sizes). */
  maxTotalBytes: number;
  /** Hard cap on entry count. */
  maxEntries: number;
}

export interface ExtractionResult {
  entriesExtracted: number;
  totalBytes: number;
}

export class ExtractionError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "ExtractionError";
  }
}

interface PlannedEntry {
  entry: yauzl.Entry;
  targetPath: string;
  isDirectory: boolean;
}

function openZip(zipPath: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: false }, (error, zipFile) => {
      if (error) reject(error);
      else resolve(zipFile);
    });
  });
}

/**
 * Security-hardened archive extraction (spec §6).
 *
 * Two-phase design: first collect the entry list (metadata only — no throwing
 * inside yauzl event handlers), then validate the whole plan before a single
 * byte is written, then extract sequentially.
 *
 * Enforced guarantees:
 *  - No absolute paths, no ".." traversal, no writes outside the destination.
 *  - Total uncompressed size and entry-count budgets.
 *  - Extraction happens into a staging directory chosen by the caller, so a
 *    rejected archive never reaches an activated installation.
 */
export async function extractArchiveSafely(
  zipPath: string,
  destinationDirectory: string,
  options: ExtractionOptions
): Promise<ExtractionResult> {
  await fs.mkdir(destinationDirectory, { recursive: true });
  const destRoot = path.resolve(destinationDirectory);
  const zipFile = await openZip(zipPath);

  try {
    const entries = await collectEntries(zipFile);

    if (entries.length > options.maxEntries) {
      throw new ExtractionError(
        `Archive contains ${entries.length} entries, over budget ${options.maxEntries}`,
        "ENTRY_BUDGET_EXCEEDED"
      );
    }
    let totalPlannedBytes = 0;
    const plan: PlannedEntry[] = [];
    for (const entry of entries) {
      validateEntryName(entry.fileName, destRoot);
      const isDirectory = entry.fileName.endsWith("/");
      if (!isDirectory && entry.uncompressedSize > 0) {
        totalPlannedBytes += entry.uncompressedSize;
        if (totalPlannedBytes > options.maxTotalBytes) {
          throw new ExtractionError(
            `Archive exceeds extraction size budget (${options.maxTotalBytes} bytes)`,
            "SIZE_BUDGET_EXCEEDED"
          );
        }
      }
      plan.push({
        entry,
        targetPath: path.resolve(destRoot, entry.fileName),
        isDirectory,
      });
    }

    let extracted = 0;
    for (const planned of plan) {
      if (planned.isDirectory) {
        await fs.mkdir(planned.targetPath, { recursive: true });
      } else {
        await fs.mkdir(path.dirname(planned.targetPath), { recursive: true });
        await extractEntry(zipFile, planned.entry, planned.targetPath);
      }
      extracted++;
    }
    return { entriesExtracted: extracted, totalBytes: totalPlannedBytes };
  } finally {
    zipFile.close();
  }
}

/** Collects all entry metadata. Purely observational — never throws inside events. */
function collectEntries(zipFile: yauzl.ZipFile): Promise<yauzl.Entry[]> {
  return new Promise((resolve, reject) => {
    const entries: yauzl.Entry[] = [];
    const onEntry = (entry: yauzl.Entry) => {
      entries.push(entry);
      zipFile.readEntry();
    };
    const onEnd = () => {
      cleanup();
      resolve(entries);
    };
    const onError = (error: Error) => {
      cleanup();
      // yauzl rejects traversal/absolute names at decode time; normalize
      // those into our own error codes.
      if (/^(absolute path|invalid relative path)/.test(error.message)) {
        reject(new ExtractionError(error.message, "PATH_TRAVERSAL"));
      } else {
        reject(error);
      }
    };
    const cleanup = () => {
      zipFile.removeListener("entry", onEntry);
      zipFile.removeListener("end", onEnd);
      zipFile.removeListener("error", onError);
    };
    zipFile.on("entry", onEntry);
    zipFile.on("end", onEnd);
    zipFile.on("error", onError);
    zipFile.readEntry();
  });
}

function validateEntryName(fileName: string, destRoot: string): void {
  if (fileName.startsWith("/") || /^[A-Za-z]:[\\/]/.test(fileName)) {
    throw new ExtractionError(`Absolute path in archive: ${fileName}`, "PATH_TRAVERSAL");
  }
  const normalized = path.normalize(fileName);
  if (normalized === ".." || normalized.startsWith(`..${path.sep}`)) {
    throw new ExtractionError(`Path traversal in archive: ${fileName}`, "PATH_TRAVERSAL");
  }
  const resolved = path.resolve(destRoot, fileName);
  if (resolved !== destRoot && !resolved.startsWith(destRoot + path.sep)) {
    throw new ExtractionError(`Entry escapes destination: ${fileName}`, "WRITE_OUTSIDE_DESTINATION");
  }
}

function extractEntry(zipFile: yauzl.ZipFile, entry: yauzl.Entry, targetPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    zipFile.openReadStream(entry, (error, readStream) => {
      if (error || !readStream) {
        reject(new ExtractionError(`Cannot read ${entry.fileName}`, "STREAM_ERROR"));
        return;
      }
      pipeline(readStream, createWriteStream(targetPath, { mode: 0o755 }))
        .then(() => resolve())
        .catch(reject);
    });
  });
}
