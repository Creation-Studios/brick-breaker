// Serves the game on this computer at /brick-breaker/, as GitHub Pages will.
// Run with: node tests/serve.js [port]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TESTS = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(TESTS, '..');
const BASE = '/brick-breaker/';
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };

// With stubs, art/ and audio/ come from tests/stubs/ instead of the game.
export async function serve(port = 0, { stubs = false } = {}) {
  const server = createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url, 'http://localhost');
      if (!pathname.startsWith(BASE)) throw new Error('outside the game');
      const name = decodeURIComponent(pathname.slice(BASE.length)) || 'index.html';
      const root = stubs && /^(art|audio)\//.test(name) ? path.join(TESTS, 'stubs') : ROOT;
      const file = path.join(root, name);
      if (!file.startsWith(root + path.sep)) throw new Error('outside the game');
      const body = await readFile(file);
      response.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}${BASE}`, close: () => server.close() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await serve(Number(process.argv[2]) || 8080);
  console.log(`Brick Breaker is at ${url} (Ctrl+C to stop)`);
}
