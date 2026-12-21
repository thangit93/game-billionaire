import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { extname, resolve, sep } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
};
const portIndex = process.argv.indexOf('--port');
const port = Number(portIndex === -1 ? process.env.PORT ?? 4173 : process.argv[portIndex + 1]);
const server = createServer(async (request, response) => {
  let route;
  try {
    route = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    response.writeHead(400).end();
    return;
  }

  const file = resolve(root, route === '/' ? 'index.html' : '.' + route);
  const relative = file.slice(root.length);
  if (!file.startsWith(root) || (relative !== 'index.html' &&
    !relative.startsWith('src' + sep) && !relative.startsWith('assets' + sep))) {
    response.writeHead(404).end('Not found');
    return;
  }

  const type = types[extname(file)];
  if (!type || !await stat(file).then((info) => info.isFile(), () => false)) {
    response.writeHead(404).end('Not found');
    return;
  }

  response.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
  if (request.method === 'HEAD') response.end();
  else createReadStream(file).pipe(response);
});

server.listen(port, '127.0.0.1', () => console.log(`Phố Phường mở tại http://127.0.0.1:${server.address().port}/`));
