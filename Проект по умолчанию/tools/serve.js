/*
 * cheeze. / локальный сервер (Node, без зависимостей)
 *
 * Отдаёт статику проекта и, если найден puzzles.sqlite (см. tools/import-lichess-puzzles.js),
 * API поверх полной базы Lichess:
 *   GET  /api/health
 *   POST /api/puzzles/query  { ratingMin, ratingMax, themesAny, themesAll, excludeIds, limit }
 *
 * Если базы нет, приложение автоматически работает со статическими паками data/puzzles.
 *
 * Запуск:
 *   node tools/serve.js                 # http://localhost:8123
 *   node tools/serve.js --port 8080
 *   node tools/serve.js --no-db         # принудительно только паки
 *   node tools/serve.js --db D:\path\puzzles.sqlite
 */
'use strict';

const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const MIB = 1024 * 1024;

function parseArgs(argv) {
  const args = { port: 8123, db: null, noDb: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--no-db' || a === '--static') args.noDb = true;
    else if (a === '--port' && argv[i + 1]) args.port = Number(argv[++i]) || 8123;
    else if (a.startsWith('--port=')) args.port = Number(a.slice(7)) || 8123;
    else if (a === '--db' && argv[i + 1]) args.db = argv[++i];
    else if (a.startsWith('--db=')) args.db = a.slice(5);
  }
  return args;
}

function defaultDataDir() {
  if (process.env.CHEEZE_DATA_DIR) return path.resolve(process.env.CHEEZE_DATA_DIR);
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) return path.join(process.env.LOCALAPPDATA, 'cheeze');
  return path.join(os.homedir(), '.cache', 'cheeze');
}

const args = parseArgs(process.argv.slice(2));
const dbPath = path.resolve(args.db || path.join(defaultDataDir(), 'puzzles.sqlite'));

/* ------------------------------------------------------------------ */
/* SQLite (полная база)                                                */
/* ------------------------------------------------------------------ */

let db = null;
let totalPuzzles = 0;
let metaInfo = {};
let dbError = null;

if (!args.noDb && fs.existsSync(dbPath)) {
  try {
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(dbPath, { readOnly: true });
    totalPuzzles = db.prepare('SELECT COUNT(*) AS c FROM puzzles').get().c;
    const rows = db.prepare('SELECT key, value FROM meta').all();
    rows.forEach((r) => { metaInfo[r.key] = r.value; });
  } catch (err) {
    dbError = err.message;
    db = null;
  }
}

const THEME_RE = /^[A-Za-z0-9]+$/;
const stmtCache = new Map();

function statement(sql) {
  let stmt = stmtCache.get(sql);
  if (!stmt) {
    stmt = db.prepare(sql);
    if (stmtCache.size > 60) stmtCache.clear();
    stmtCache.set(sql, stmt);
  }
  return stmt;
}

function compactRow(r) {
  return [
    r.id, r.fen, r.moves, r.rating, r.rd, r.popularity, r.plays,
    String(r.themes || '').trim(), r.game_url || '', r.opening_tags || '', r.daily_date || ''
  ];
}

function queryPuzzles(body) {
  if (!db) return [];
  let min = Number(body.ratingMin);
  let max = Number(body.ratingMax);
  if (!isFinite(min)) min = 0;
  if (!isFinite(max)) max = 3000;
  if (min > max) { const t = min; min = max; max = t; }
  min = Math.max(0, Math.round(min));
  max = Math.min(4000, Math.round(max));
  let limit = Math.round(Number(body.limit) || 120);
  limit = Math.max(1, Math.min(300, limit));

  const themesAny = (Array.isArray(body.themesAny) ? body.themesAny : []).filter((t) => THEME_RE.test(String(t)));
  const themesAll = (Array.isArray(body.themesAll) ? body.themesAll : []).filter((t) => THEME_RE.test(String(t)));
  const exclude = (Array.isArray(body.excludeIds) ? body.excludeIds : [])
    .filter((id) => /^[A-Za-z0-9_-]{1,40}$/.test(String(id)))
    .slice(0, 250);

  const where = ['rating BETWEEN ? AND ?'];
  const params = [min, max];
  if (themesAny.length) {
    where.push('(' + themesAny.map(() => 'themes LIKE ?').join(' OR ') + ')');
    themesAny.forEach((t) => params.push('% ' + t + ' %'));
  }
  themesAll.forEach((t) => {
    where.push('themes LIKE ?');
    params.push('% ' + t + ' %');
  });
  if (exclude.length) {
    where.push('id NOT IN (' + exclude.map(() => '?').join(',') + ')');
    params.push(...exclude);
  }
  const cols = 'id, fen, moves, rating, rd, popularity, plays, themes, game_url, opening_tags, daily_date';
  const extraWhere = where.slice(1); // без rating BETWEEN — он свой у каждого среза
  const extraParams = params.slice(2);
  const out = [];
  const used = new Set();

  /*
   * Быстрая случайная выборка без COUNT(*) и тяжёлых OFFSET:
   * несколько случайных узких окон по рейтингу, каждое — короткий проход по индексу.
   */
  const span = Math.max(0, max - min);
  const sliceWidth = Math.max(20, Math.min(140, Math.round(span / 3) || 20));
  const slices = 8;
  const takePerSlice = Math.max(8, Math.ceil(limit / 4));

  for (let s = 0; s < slices && out.length < limit; s++) {
    const subMin = span > sliceWidth ? min + Math.floor(Math.random() * (span - sliceWidth)) : min;
    const subMax = Math.min(max, subMin + sliceWidth);
    const sql = 'SELECT ' + cols + ' FROM puzzles WHERE rating BETWEEN ? AND ?' +
      (extraWhere.length ? ' AND ' + extraWhere.join(' AND ') : '') +
      ' ORDER BY rating LIMIT ?';
    const take = Math.min(takePerSlice, limit - out.length);
    let rows;
    try {
      rows = statement(sql).all(subMin, subMax, ...extraParams, take);
    } catch (err) {
      rows = [];
    }
    for (const r of rows) {
      if (used.has(r.id)) continue;
      used.add(r.id);
      out.push(compactRow(r));
      if (out.length >= limit) break;
    }
  }

  // Если редкая тема не попалась в случайные срезы — берём первые подходящие по диапазону.
  if (out.length < limit) {
    const fallbackSql = 'SELECT ' + cols + ' FROM puzzles WHERE rating BETWEEN ? AND ?' +
      (extraWhere.length ? ' AND ' + extraWhere.join(' AND ') : '') +
      ' ORDER BY rating LIMIT ?';
    try {
      const rows = statement(fallbackSql).all(min, max, ...extraParams, limit);
      for (const r of rows) {
        if (used.has(r.id)) continue;
        used.add(r.id);
        out.push(compactRow(r));
        if (out.length >= limit) break;
      }
    } catch (err) { /* пустой результат */ }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Статика с gzip-кэшем                                                */
/* ------------------------------------------------------------------ */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
};
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.json', '.svg', '.txt']);
const fileCache = new Map(); // file → { mtimeMs, size, raw, gz }

function loadFile(fullPath, ext) {
  const stat = fs.statSync(fullPath);
  let entry = fileCache.get(fullPath);
  if (!entry || entry.mtimeMs !== stat.mtimeMs || entry.size !== stat.size) {
    const raw = fs.readFileSync(fullPath);
    const gz = COMPRESSIBLE.has(ext) && raw.length > 1024 ? zlib.gzipSync(raw, { level: 6 }) : null;
    entry = { mtimeMs: stat.mtimeMs, size: stat.size, raw, gz };
    fileCache.set(fullPath, entry);
  }
  return entry;
}

function send(res, status, headers, body) {
  res.writeHead(status, Object.assign({
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*'
  }, headers));
  res.end(body);
}

function sendJson(res, status, data) {
  const body = Buffer.from(JSON.stringify(data), 'utf8');
  send(res, status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' }, body);
}

function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleApi(req, res, pathname) {
  if (req.method === 'OPTIONS') {
    send(res, 204, { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' }, '');
    return true;
  }
  if (pathname === '/api/health' && req.method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      db: !!db,
      error: dbError,
      puzzles: totalPuzzles,
      meta: db ? { source: metaInfo.source_url || '', importedAt: metaInfo.imported_at || '', lastModified: metaInfo.last_modified || '', etag: metaInfo.etag || '' } : null,
      packs: fs.existsSync(path.join(ROOT, 'data', 'puzzles', 'manifest.json'))
    });
    return true;
  }
  if (pathname === '/api/puzzles/query' && req.method === 'POST') {
    if (!db) { sendJson(res, 503, { error: 'База SQLite не найдена — используйте статические паки' }); return true; }
    try {
      const raw = await readBody(req, 128 * 1024);
      const body = raw ? JSON.parse(raw) : {};
      const puzzles = queryPuzzles(body);
      sendJson(res, 200, { puzzles, count: puzzles.length, total: totalPuzzles });
    } catch (err) {
      sendJson(res, 400, { error: err.message || 'bad request' });
    }
    return true;
  }
  return false;
}

function handleStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, { 'Content-Type': 'text/plain; charset=utf-8' }, '405 Method Not Allowed');
    return;
  }
  let relative;
  try { relative = decodeURIComponent(pathname); } catch (err) { relative = '/'; }
  if (relative === '/' || relative === '') relative = '/index.html';

  const fullPath = path.resolve(ROOT, '.' + relative);
  if (fullPath !== ROOT && !fullPath.startsWith(ROOT + path.sep)) {
    send(res, 403, { 'Content-Type': 'text/plain; charset=utf-8' }, '403 Forbidden');
    return;
  }
  let target = fullPath;
  try {
    if (fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
  } catch (err) { /* нет файла */ }

  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    const notFound = path.join(ROOT, '404.html');
    if (fs.existsSync(notFound)) {
      const body = fs.readFileSync(notFound);
      send(res, 404, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': body.length }, req.method === 'HEAD' ? '' : body);
    } else {
      send(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, '404 Not Found');
    }
    return;
  }

  const ext = path.extname(target).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const cacheControl = ext === '.json' || ext === '.html' ? 'no-cache' : 'no-cache';
  try {
    const entry = loadFile(target, ext);
    const useGz = !!entry.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    const body = useGz ? entry.gz : entry.raw;
    const headers = {
      'Content-Type': type,
      'Content-Length': body.length,
      'Cache-Control': cacheControl
    };
    if (useGz) headers['Content-Encoding'] = 'gzip';
    if (ext === '.json') headers['Vary'] = 'Accept-Encoding';
    send(res, 200, headers, req.method === 'HEAD' ? '' : body);
  } catch (err) {
    send(res, 500, { 'Content-Type': 'text/plain; charset=utf-8' }, '500 ' + err.message);
  }
}

/* ------------------------------------------------------------------ */
/* Сервер                                                              */
/* ------------------------------------------------------------------ */

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    if (pathname.startsWith('/api/')) {
      const handled = await handleApi(req, res, pathname);
      if (handled) return;
      sendJson(res, 404, { error: 'Неизвестный метод API' });
      return;
    }
    handleStatic(req, res, pathname);
  } catch (err) {
    try { sendJson(res, 500, { error: err.message || 'server error' }); } catch (e) { /* ignore */ }
  }
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.error('Порт ' + args.port + ' занят. Попробуйте: node tools/serve.js --port ' + (args.port + 1));
  } else {
    console.error('Ошибка сервера: ' + (err && err.message ? err.message : err));
  }
  process.exit(1);
});

server.listen(args.port, '0.0.0.0', () => {
  console.log('');
  console.log('  cheeze. — локальный сервер');
  console.log('  На компьютере:  http://localhost:' + args.port);
  const nets = os.networkInterfaces();
  const ips = [];
  Object.keys(nets).forEach((name) => {
    (nets[name] || []).forEach((net) => {
      if (net.family === 'IPv4' && !net.internal) ips.push(net.address);
    });
  });
  ips.forEach((ip) => console.log('  С телефона:     http://' + ip + ':' + args.port));
  if (db) {
    console.log('  База:           SQLite · ' + totalPuzzles.toLocaleString('ru-RU') + ' задач (' + dbPath + ')');
  } else {
    console.log('  База:           статические паки data/puzzles' + (dbError ? ' (SQLite: ' + dbError + ')' : ''));
    if (!fs.existsSync(path.join(ROOT, 'data', 'puzzles', 'manifest.json'))) {
      console.log('  Внимание:       паки ещё не собраны — выполните node tools/import-lichess-puzzles.js');
    }
  }
  console.log('  Ctrl+C — остановить');
  console.log('');
});

process.on('SIGINT', () => {
  try { if (db) db.close(); } catch (err) { /* ignore */ }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 300);
});
