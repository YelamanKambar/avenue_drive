#!/usr/bin/env node
// Zero-dependency static file server for Avenue Drive.
// Usage: node server.mjs [port]   (or set PORT). Defaults to 5173.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HOST = process.env.HOST || '127.0.0.1';
const argPort = process.argv[2] && /^\d+$/.test(process.argv[2]) ? Number(process.argv[2]) : null;
const BASE_PORT = argPort || Number(process.env.PORT) || 5173;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, `http://${req.headers.host || 'localhost'}`).pathname);
  } catch {
    return send(res, 400, 'Bad Request');
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const filePath = path.normalize(path.join(ROOT, pathname));
  // Keep requests inside the project directory.
  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
    return send(res, 403, 'Forbidden');
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) return send(res, 404, 'Not Found');
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-cache',
    };
    if (req.method === 'HEAD') return send(res, 200, '', headers);
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => send(res, 500, 'Internal Server Error'));
    stream.on('open', () => {
      res.writeHead(200, headers);
      stream.pipe(res);
    });
  });
});

let port = BASE_PORT;
let attempts = 0;
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && !argPort && attempts < 12) {
    attempts++;
    port++;
    setTimeout(() => server.listen(port, HOST), 20);
  } else {
    console.error(`[avenue-drive] Server error: ${err.message}`);
    process.exit(1);
  }
});

server.on('listening', () => {
  console.log('');
  console.log('  Alder Bay · Avenue Drive');
  console.log(`  Serving ${ROOT}`);
  console.log(`  Open http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${port}/`);
  console.log('  Press Ctrl+C to stop.');
  console.log('');
});

server.listen(port, HOST);
