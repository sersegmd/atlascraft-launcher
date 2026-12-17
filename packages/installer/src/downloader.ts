import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { createWriteStream, createReadStream, promises as fs } from "node:fs";
import path from "node:path";
import type { DownloadProgress, DownloadStateRecord } from "@atlascraft/shared";

export interface DownloaderConfig {
  /** Injectable fetch (for tests). */
  fetchImpl?: typeof fetch;
  /** Progress callback throttle interval in ms. */
  progressIntervalMs?: number;
  /** Persist the download state after each progress tick. */
  onStatePersist?: (record: DownloadStateRecord) => void;
}

export interface DownloadRequest {
  downloadId: string;
  label: string;
  url: string;
  destinationPath: string;
  expectedSha256?: string;
  expectedSizeBytes?: number;
}

/**
 * Full-package downloader with HTTP Range resumability.
 *
 * Contract (Addendum §4):
 *  - Resume requires server Range support (206 + Content-Range + If-Range).
 *  - If the server does not support Range, the download restarts from zero.
 *  - Changed artifacts (ETag mismatch / 200 on resume) discard partial state.
 *  - Partial files are never treated as valid packages: the caller must run
 *    integrity verification (size + SHA-256) after completion.
 */
export class HttpDownloader {
  private readonly fetchImpl: typeof fetch;
  private readonly progressIntervalMs: number;
  private readonly onStatePersist?: (record: DownloadStateRecord) => void;
  private readonly active = new Map<string, AbortController>();

  constructor(config: DownloaderConfig = {}) {
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.progressIntervalMs = config.progressIntervalMs ?? 250;
    this.onStatePersist = config.onStatePersist;
  }

  cancel(downloadId: string): void {
    this.active.get(downloadId)?.abort();
  }

  /**
   * Downloads (or resumes) an artifact into destinationPath.
   * Throws on failure; callers verify integrity afterwards.
   */
  async download(
    request: DownloadRequest,
    onProgress: (progress: DownloadProgress) => void,
    resumeState?: DownloadStateRecord
  ): Promise<{ bytesDownloaded: number; resumed: boolean }> {
    const controller = new AbortController();
    this.active.set(request.downloadId, controller);

    const partialPath = `${request.destinationPath}.partial`;
    await fs.mkdir(path.dirname(request.destinationPath), { recursive: true });

    let offset = 0;
    let resumed = false;
    let etag: string | null = null;
    let lastModified: string | null = null;

    if (resumeState) {
      try {
        const stat = await fs.stat(resumeState.partialFilePath);
        offset = stat.size;
        etag = resumeState.etag;
        lastModified = resumeState.lastModified;
        resumed = offset > 0;
      } catch {
        offset = 0;
      }
    }

    const headers: Record<string, string> = { accept: "application/octet-stream" };
    if (offset > 0) {
      headers["range"] = `bytes=${offset}-`;
      if (etag) headers["if-range"] = etag;
      else if (lastModified) headers["if-range"] = lastModified;
    }

    const response = await this.fetchImpl(request.url, {
      headers,
      signal: controller.signal,
    });

    if (offset > 0 && response.status === 200) {
      // Server ignored the Range request (or the artifact changed) — restart.
      offset = 0;
      resumed = false;
      await fs.rm(partialPath, { force: true });
    }

    if (!response.ok || !response.body) {
      throw new Error(`Download failed: HTTP ${response.status} for ${request.url}`);
    }

    const rangeSupported =
      offset === 0
        ? (response.headers.get("accept-ranges") ?? "").includes("bytes") || response.status === 206
        : response.status === 206;

    // On a fresh (non-resume) request, only trust resume capability the
    // server advertises; on resume requests a 206 was mandatory above.
    if (offset > 0 && !rangeSupported) {
      throw new Error("Server returned non-206 for a range request");
    }

    etag = response.headers.get("etag");
    lastModified = response.headers.get("last-modified");
    const totalBytes =
      Number(response.headers.get("content-length") ?? 0) + offset ||
      request.expectedSizeBytes ||
      0;

    let received = offset;
    let lastTick = 0;
    let lastTickBytes = offset;
    let lastTickTime = Date.now();
    let speed = 0;

    const persistState = (state: DownloadStateRecord["state"]) => {
      this.onStatePersist?.({
        downloadId: request.downloadId,
        label: request.label,
        artifactUrl: request.url,
        destinationPath: request.destinationPath,
        expectedSizeBytes: request.expectedSizeBytes ?? null,
        expectedSha256: request.expectedSha256 ?? null,
        downloadedBytes: received,
        etag,
        lastModified,
        partialFilePath: partialPath,
        state,
        updatedAt: new Date().toISOString(),
      });
    };

    try {
      const nodeStream = Readable.fromWeb(response.body as never);
      const out = createWriteStream(partialPath, { flags: offset > 0 ? "a" : "w" });
      nodeStream.on("data", (chunk: Buffer) => {
        received += chunk.length;
        const now = Date.now();
        if (now - lastTick >= this.progressIntervalMs) {
          const dt = (now - lastTickTime) / 1000;
          speed = dt > 0 ? (received - lastTickBytes) / dt : 0;
          lastTick = now;
          lastTickBytes = received;
          lastTickTime = now;
          onProgress({
            downloadId: request.downloadId,
            label: request.label,
            state: "downloading",
            bytesDownloaded: received,
            totalBytes: Math.max(totalBytes, received),
            bytesPerSecond: speed,
          });
          persistState("downloading");
        }
      });
      await pipeline(nodeStream, out);
    } catch (error) {
      persistState("paused"); // interrupted; partial state kept for resume
      throw error;
    }

    // If the server didn't support ranges and we're done, move partial → final.
    await fs.rename(partialPath, request.destinationPath);
    onProgress({
      downloadId: request.downloadId,
      label: request.label,
      state: "completed",
      bytesDownloaded: received,
      totalBytes: Math.max(totalBytes, received),
      bytesPerSecond: 0,
    });
    persistState("completed");
    this.active.delete(request.downloadId);
    return { bytesDownloaded: received, resumed };
  }
}
