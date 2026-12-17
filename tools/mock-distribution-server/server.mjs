/**
 * Mock distribution server: serves the fixtures directory over HTTP with
 * full Range/Accept-Ranges/ETag/If-Range support (required by the resumable
 * download contract) so the launcher and tests can run against it.
 */
import { createServer } from "node:http";
import { createReadStream, statSync, existsSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
const PORT = Number(process.env.MOCK_SERVER_PORT ?? 4567);

const mime = {
  ".json": "application/json",
  ".zip": "application/zip",
  ".b64": "text/plain",
};

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", `http://localhost:${PORT}`);
  const filePath = path.join(fixturesDir, decodeURIComponent(url.pathname));

  if (!filePath.startsWith(fixturesDir) || !existsSync(filePath) || !statSync(filePath).isFile()) {
    response.writeHead(404, { "Content-Type": "text/plain" });
    response.end("not found");
    return;
  }

  const stat = statSync(filePath);
  const etag = `"${createHash("sha256").update(filePath).digest("hex").slice(0, 16)}-${stat.size}-${Math.floor(stat.mtimeMs)}"`;
  const headers = {
    "Content-Type": mime[path.extname(filePath)] ?? "application/octet-stream",
    "Accept-Ranges": "bytes",
    ETag: etag,
    "Last-Modified": stat.mtime.toUTCString(),
  };

  const range = request.headers.range;
  if (range) {
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (!match) {
      response.writeHead(416);
      response.end();
      return;
    }
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : stat.size - 1;
    if (start >= stat.size || end >= stat.size || start > end) {
      response.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      response.end();
      return;
    }
    // If-Range: only serve a partial response when the validator still matches.
    const ifRange = request.headers["if-range"];
    if (ifRange && ifRange !== etag) {
      response.writeHead(200, { ...headers, "Content-Length": stat.size });
      createReadStream(filePath).pipe(response);
      return;
    }
    response.writeHead(206, {
      ...headers,
      "Content-Range": `bytes ${start}-${end}/${stat.size}`,
      "Content-Length": end - start + 1,
    });
    createReadStream(filePath, { start, end }).pipe(response);
    return;
  }

  response.writeHead(200, { ...headers, "Content-Length": stat.size });
  createReadStream(filePath).pipe(response);
});

server.listen(PORT, () => {
  console.log(`Mock distribution server on http://localhost:${PORT}`);
});
