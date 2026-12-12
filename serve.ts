// A tiny static server for game/ (Node 22, standard library only), so
// Embervault can be played locally without a build step:
//
//   node serve.ts            # http://localhost:8080
//   node serve.ts --port 9000
//
// It sends the MIME types a browser game needs, refuses any path that
// escapes game/, answers HEAD with headers only, and otherwise does
// nothing clever: this is a development convenience bound to loopback,
// not a web server for the internet.

import { createReadStream, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const gameRoot = resolve(fileURLToPath(new URL('./game', import.meta.url)));

/** --port N when given and sane, else the conventional 8080. */
function requestedPort(argv: string[]): number {
  const flagAt = argv.indexOf('--port');
  const parsed = flagAt === -1 ? 8080 : Number(argv[flagAt + 1]);
  return Number.isInteger(parsed) && parsed > 0 && parsed < 65536 ? parsed : 8080;
}
const port = requestedPort(process.argv.slice(2));

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.txt': 'text/plain; charset=utf-8',
};

function refuse(response: ServerResponse, status: number, message: string): void {
  response.writeHead(status).end(message);
}

/**
 * Resolve a request URL to a file inside game/, or null when the path
 * is malformed or tries to escape the root (../, encoded variants —
 * decode first, then normalize, then check the prefix on the resolved
 * absolute path so no spelling of ".." slips through).
 */
function resolveRequestPath(requestUrl: string | undefined): string | null {
  const url = new URL(requestUrl ?? '/', 'http://localhost');
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const file = resolve(join(gameRoot, normalize(pathname)));
  if (file !== gameRoot && !file.startsWith(gameRoot + sep)) return null;
  return file;
}

function handleRequest(request: IncomingMessage, response: ServerResponse): void {
  const file = resolveRequestPath(request.url);
  if (file === null) {
    // Distinguish a garbled URL from an escape attempt only by status:
    // both are refused without touching the filesystem further.
    const malformed = (() => {
      try {
        decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
        return false;
      } catch {
        return true;
      }
    })();
    refuse(response, malformed ? 400 : 403, malformed ? 'bad request' : 'forbidden');
    return;
  }

  let size: number;
  try {
    const stats = statSync(file);
    if (!stats.isFile()) throw new Error('not a file');
    size = stats.size;
  } catch {
    refuse(response, 404, 'not found');
    return;
  }

  response.writeHead(200, {
    'content-type': MIME_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'content-length': size,
    // Local development: always serve the file as it is on disk now.
    'cache-control': 'no-store',
  });
  // HEAD gets the headers only (health checks, curl -I); GET streams.
  if (request.method === 'HEAD') response.end();
  else createReadStream(file).pipe(response);
}

createServer(handleRequest).listen(port, '127.0.0.1', () => {
  console.log(`game/ is on http://localhost:${port}`);
});
