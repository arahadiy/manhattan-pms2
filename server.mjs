import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const assetTypes = new Map([
  ['/index.html', 'text/html; charset=utf-8'],
  ['/style.css', 'text/css; charset=utf-8'],
  ['/app.mjs', 'text/javascript; charset=utf-8'],
  ['/domain.mjs', 'text/javascript; charset=utf-8'],
  ['/demo-login.mjs', 'text/javascript; charset=utf-8'],
]);

const port = Number(process.env.PORT ?? 4173);
const host = '127.0.0.1';
const root = fileURLToPath(new URL('.', import.meta.url));
const securityHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

createServer(async (request, response) => {
  const send = (status, headers, body) => {
    response.writeHead(status, { ...securityHeaders, ...headers });
    response.end(request.method === 'HEAD' ? undefined : body);
  };
  if (!['GET', 'HEAD'].includes(request.method)) {
    send(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' }, 'Metode tidak diizinkan.');
    return;
  }
  let pathname;
  try {
    pathname = new URL(request.url, 'http://localhost').pathname;
  } catch {
    send(400, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Permintaan tidak valid.');
    return;
  }
  if (pathname === '/') pathname = '/index.html';
  const type = assetTypes.get(pathname);
  if (!type) {
    send(404, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Tidak ditemukan.');
    return;
  }
  try {
    const body = await readFile(resolve(root, pathname.slice(1)));
    send(200, { 'Content-Type': type, 'Content-Length': body.length }, body);
  } catch (error) {
    console.error('Gagal membuka aset demo:', error.code ?? error.name);
    send(500, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Aset demo tidak dapat dibuka.');
  }
}).listen(port, host, () => {
  console.log(`Manhattan PMS v2 · demo lokal: http://${host}:${port}/`);
});
