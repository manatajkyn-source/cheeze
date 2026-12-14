/*
 * cheeze. / импорт базы задач Lichess
 *
 * Что делает:
 *   1. Один раз скачивает официальный архив lichess_db_puzzle.csv.zst (~297 МиБ, CC0)
 *      в локальную папку вне OneDrive (%LOCALAPPDATA%\cheeze на Windows).
 *   2. Потоково распаковывает zstd и пачками заливает задачи в SQLite
 *      (node:sqlite, без npm-зависимостей) с индексами по рейтингу и темам.
 *   3. Дубликаты по PuzzleId отбрасываются (PRIMARY KEY + INSERT OR IGNORE).
 *   4. Параллельно собирает сжатые статические паки настоящих задач Lichess
 *      (data/puzzles/pack-*.json + manifest.json) для статики и мобильного режима.
 *
 * Запуск:
 *   node tools/import-lichess-puzzles.js
 *   node tools/import-lichess-puzzles.js --update          # проверить обновления базы
 *   node tools/import-lichess-puzzles.js --packs-only      # только пересобрать паки
 *   node tools/import-lichess-puzzles.js --source <file> --db <file> --packs <dir>
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const readline = require('readline');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const repo = require(path.join(ROOT, 'js/core/puzzle-repository.js'));

const SOURCE_URL = 'https://database.lichess.org/lichess_db_puzzle.csv.zst';

/* Статические паки: 8 диапазонов рейтинга, всего 45 000 задач. */
const BANDS = [
  { key: '0400', min: 300, max: 749, cap: 5000 },
  { key: '0750', min: 750, max: 999, cap: 6000 },
  { key: '1000', min: 1000, max: 1249, cap: 7000 },
  { key: '1250', min: 1250, max: 1499, cap: 7000 },
  { key: '1500', min: 1500, max: 1749, cap: 7000 },
  { key: '1750', min: 1750, max: 1999, cap: 6000 },
  { key: '2000', min: 2000, max: 2249, cap: 4500 },
  { key: '2250', min: 2250, max: 3000, cap: 2500 }
];

const PACK_QUALITY = { minPopularity: 70, minPlays: 150, maxRd: 110 };
const BATCH_SIZE = 4000;
const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

function log(message) {
  const t = new Date().toISOString().slice(11, 19);
  console.log('[' + t + '] ' + message);
}

function parseArgs(argv) {
  const args = {
    source: null, db: null, packs: null,
    update: false, force: false, packsOnly: false, forceDb: false, forcePacks: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--update') args.update = true;
    else if (a === '--force') args.force = true;
    else if (a === '--packs-only') args.packsOnly = true;
    else if (a === '--force-db') args.forceDb = true;
    else if (a === '--force-packs') args.forcePacks = true;
    else if (a.startsWith('--source=')) args.source = a.slice(9);
    else if (a.startsWith('--db=')) args.db = a.slice(5);
    else if (a.startsWith('--packs=')) args.packs = a.slice(8);
    else if (a === '--source' || a === '--db' || a === '--packs') {
      args[a.slice(2)] = argv[++i];
    }
  }
  return args;
}

function defaultDataDir() {
  if (process.env.CHEEZE_DATA_DIR) return path.resolve(process.env.CHEEZE_DATA_DIR);
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    return path.join(process.env.LOCALAPPDATA, 'cheeze');
  }
  return path.join(os.homedir(), '.cache', 'cheeze');
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function freeBytes(dir) {
  try {
    const st = fs.statfsSync(dir);
    return Number(st.bavail) * Number(st.bsize);
  } catch (err) {
    return -1;
  }
}

function fmtBytes(n) {
  if (n < 0) return 'н/д';
  if (n >= GIB) return (n / GIB).toFixed(2) + ' ГиБ';
  return (n / MIB).toFixed(1) + ' МиБ';
}

function readJsonSafe(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (err) { return null; }
}

async function headRemote(url) {
  const res = await fetch(url, { method: 'HEAD' });
  if (!res.ok) throw new Error('HEAD ' + url + ' → ' + res.status);
  return {
    bytes: Number(res.headers.get('content-length')) || 0,
    etag: res.headers.get('etag') || '',
    lastModified: res.headers.get('last-modified') || ''
  };
}

async function downloadSource(url, target, metaFile) {
  ensureDir(path.dirname(target));
  log('Проверяю свободное место в ' + path.dirname(target));
  const head = await headRemote(url);
  const free = freeBytes(path.dirname(target));
  const required = Math.max(4 * GIB, head.bytes * 4);
  log('Архив Lichess: ' + fmtBytes(head.bytes) + ' · свободно: ' + fmtBytes(free) + ' · нужно минимум: ' + fmtBytes(required));
  if (free >= 0 && free < required) {
    throw new Error('Недостаточно свободного места для импорта базы (нужно ' + fmtBytes(required) + ', свободно ' + fmtBytes(free) + ').');
  }

  const part = target + '.part';
  let lastPct = -10;
  let received = 0;
  const t0 = Date.now();
  log('Скачиваю ' + url + ' (один раз, ~297 МиБ)…');
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error('Не удалось скачать архив: HTTP ' + res.status);

  const out = fs.createWriteStream(part);
  try {
    for await (const chunk of res.body) {
      if (!out.write(chunk)) {
        await new Promise((resolve, reject) => {
          out.once('drain', resolve);
          out.once('error', reject);
        });
      }
      received += chunk.length;
      const pct = head.bytes ? Math.floor((received / head.bytes) * 100) : 0;
      if (pct >= lastPct + 10) {
        lastPct = pct;
        log('  скачано ' + pct + '% (' + fmtBytes(received) + ')');
      }
    }
  } finally {
    await new Promise((resolve, reject) => {
      out.end((err) => (err ? reject(err) : resolve()));
    });
  }
  fs.renameSync(part, target);
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  log('Архив сохранён: ' + target + ' (' + fmtBytes(received) + ' за ' + secs + ' с)');
  fs.writeFileSync(metaFile, JSON.stringify({
    url, bytes: received, etag: head.etag, lastModified: head.lastModified, downloadedAt: new Date().toISOString()
  }, null, 2));
  return { bytes: received, etag: head.etag, lastModified: head.lastModified };
}

/* ------------------------------------------------------------------ */
/* SQLite                                                              */
/* ------------------------------------------------------------------ */

function openDatabase(dbPath) {
  ensureDir(path.dirname(dbPath));
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS puzzles (
      id TEXT PRIMARY KEY,
      fen TEXT NOT NULL,
      moves TEXT NOT NULL,
      rating INTEGER NOT NULL,
      rd INTEGER NOT NULL DEFAULT 0,
      popularity INTEGER NOT NULL DEFAULT 0,
      plays INTEGER NOT NULL DEFAULT 0,
      themes TEXT NOT NULL DEFAULT '',
      game_url TEXT NOT NULL DEFAULT '',
      opening_tags TEXT NOT NULL DEFAULT '',
      daily_date TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_puzzles_rating ON puzzles(rating);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  return db;
}

function setMeta(db, key, value) {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, String(value));
}

function getMeta(db, key) {
  try {
    const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
    return row ? row.value : null;
  } catch (err) {
    return null;
  }
}

function removeDbFiles(dbPath) {
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(dbPath + suffix); } catch (err) { /* файла нет */ }
  }
}

/* ------------------------------------------------------------------ */
/* Потоковая обработка CSV                                             */
/* ------------------------------------------------------------------ */

function bandForRating(rating) {
  for (let i = 0; i < BANDS.length; i++) {
    const b = BANDS[i];
    if (rating >= b.min && rating <= b.max) return b;
  }
  return null;
}

function isPackEligible(p) {
  return p.rating >= 300 && p.rating <= 3000 &&
    p.popularity >= PACK_QUALITY.minPopularity &&
    p.plays >= PACK_QUALITY.minPlays &&
    p.ratingDeviation <= PACK_QUALITY.maxRd;
}

function createReservoirs() {
  return BANDS.map((b) => ({ band: b, seen: 0, picked: [] }));
}

function offerToReservoir(reservoirs, band, puzzle) {
  const r = reservoirs.find((x) => x.band.key === band.key);
  if (!r) return;
  r.seen += 1;
  const cap = band.cap;
  if (r.picked.length < cap) {
    r.picked.push(puzzle);
  } else {
    const j = Math.floor(Math.random() * r.seen);
    if (j < cap) r.picked[j] = puzzle;
  }
}

async function streamSource(sourceFile, handlers) {
  const lower = sourceFile.toLowerCase();
  const isZst = lower.endsWith('.zst') || lower.endsWith('.zstd');
  const raw = fs.createReadStream(sourceFile);
  const stream = isZst ? raw.pipe(zlib.createZstdDecompress()) : raw;
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let lines = 0;
  for await (const line of rl) {
    if (!line) continue;
    lines += 1;
    handlers.onLine(line, lines);
  }
  return lines;
}

/* ------------------------------------------------------------------ */
/* Сборка статических паков                                            */
/* ------------------------------------------------------------------ */

function writePacks(packsDir, reservoirs, metaInfo) {
  ensureDir(packsDir);
  const manifestShards = [];
  let total = 0;

  for (const r of reservoirs) {
    const valid = [];
    let dropped = 0;
    for (const p of r.picked) {
      if (repo.validatePuzzle(p)) valid.push(repo.compactPuzzle(p));
      else dropped += 1;
    }
    valid.sort((a, b) => a[3] - b[3]);
    const file = 'pack-' + r.band.key + '.json';
    fs.writeFileSync(path.join(packsDir, file), JSON.stringify({ v: 1, rows: valid }));
    manifestShards.push({
      file,
      min: r.band.min,
      max: r.band.max,
      count: valid.length,
      title: r.band.min + '–' + r.band.max
    });
    total += valid.length;
    log('  пак ' + file + ': ' + valid.length + ' задач (отброшено невалидных: ' + dropped + ', размер ' + fmtBytes(fs.statSync(path.join(packsDir, file)).size) + ')');
  }

  const manifest = {
    version: 1,
    source: 'lichess_db_puzzle',
    license: 'CC0',
    sourceUrl: SOURCE_URL,
    generated: new Date().toISOString().slice(0, 10),
    quality: PACK_QUALITY,
    count: total,
    shards: manifestShards
  };
  fs.writeFileSync(path.join(packsDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  log('Готово: ' + path.join(packsDir, 'manifest.json') + ' · задач в паках: ' + total);
  return manifest;
}

/* ------------------------------------------------------------------ */
/* Основной сценарий                                                   */
/* ------------------------------------------------------------------ */

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dataDir = defaultDataDir();
  const sourceFile = path.resolve(args.source || path.join(dataDir, 'lichess_db_puzzle.csv.zst'));
  const dbPath = path.resolve(args.db || path.join(dataDir, 'puzzles.sqlite'));
  const packsDir = path.resolve(args.packs || path.join(ROOT, 'data', 'puzzles'));
  const sourceMetaFile = sourceFile.replace(/\.(zst|zstd|csv)$/i, '') + '.meta.json';

  log('Папка данных (вне проекта): ' + path.dirname(dbPath));
  log('Архив: ' + sourceFile);
  log('SQLite: ' + dbPath);
  log('Паки: ' + packsDir);

  const manifestFile = path.join(packsDir, 'manifest.json');
  let downloadedNow = false;
  let remoteHead = null;

  if (!args.packsOnly) {
    if (args.update) {
      try {
        remoteHead = await headRemote(SOURCE_URL);
      } catch (err) {
        log('Не удалось проверить обновления (' + err.message + '), работаю с локальной копией');
      }
    }

    const localMeta = readJsonSafe(sourceMetaFile);
    let remoteUnchanged = false;
    if (args.update && remoteHead && localMeta && fs.existsSync(sourceFile) && fs.existsSync(dbPath)) {
      remoteUnchanged = (remoteHead.etag && remoteHead.etag === localMeta.etag) ||
        (remoteHead.lastModified && remoteHead.lastModified === localMeta.lastModified);
    }
    if (remoteUnchanged && fs.existsSync(manifestFile) && !args.force && !args.forcePacks) {
      log('База уже актуальна (ETag/Last-Modified совпадают), импорт не нужен.');
      return;
    }

    if (args.force || !fs.existsSync(sourceFile) || (args.update && !remoteUnchanged)) {
      const meta = await downloadSource(SOURCE_URL, sourceFile, sourceMetaFile);
      downloadedNow = true;
      if (!remoteHead) remoteHead = meta;
    } else {
      log('Использую локальную копию архива (' + fmtBytes(fs.statSync(sourceFile).size) + '), повторное скачивание не требуется.');
    }
  } else if (!fs.existsSync(sourceFile)) {
    throw new Error('Нет локального архива ' + sourceFile + '. Запустите импорт без --packs-only.');
  }

  const needDb = !args.packsOnly && (args.forceDb || args.force || downloadedNow || !fs.existsSync(dbPath));
  const needPacks = args.forcePacks || args.force || downloadedNow || !fs.existsSync(manifestFile) || needDb;

  if (!needDb && !needPacks) {
    log('SQLite и паки уже на месте. Для пересборки используйте --force-db / --force-packs / --update.');
    return;
  }

  if (needDb) removeDbFiles(dbPath);
  const db = needDb ? openDatabase(dbPath) : null;
  let insert = null;
  if (db) {
    insert = db.prepare(`
      INSERT OR IGNORE INTO puzzles (id, fen, moves, rating, rd, popularity, plays, themes, game_url, opening_tags, daily_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
  }

  const reservoirs = createReservoirs();
  let batch = [];
  let inserted = 0;
  let duplicates = 0;
  let invalid = 0;
  let totalLines = 0;
  let eligiblePack = 0;
  const t0 = Date.now();

  function flushBatch() {
    if (!insert || !batch.length) return;
    db.exec('BEGIN');
    try {
      for (const p of batch) {
        const res = insert.run(
          p.id, p.fen, p.moves.join(' '), p.rating, p.ratingDeviation, p.popularity, p.plays,
          ' ' + p.themes.join(' ') + ' ', p.gameUrl, p.openingTags.join(' '), p.dailyDate
        );
        if (res.changes > 0) inserted += 1; else duplicates += 1;
      }
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch (e) { /* ignore */ }
      throw err;
    }
    batch = [];
  }

  log('Читаю и обрабатываю CSV потоково (пачки по ' + BATCH_SIZE + ' строк)…');
  const lines = await streamSource(sourceFile, {
    onLine(line, n) {
      if (n === 1 && line.indexOf('PuzzleId,') === 0) return; // заголовок
      const p = repo.parseCsvLine(line);
      if (!p || !repo.isStructurallyValid(p)) { invalid += 1; return; }
      totalLines += 1;

      if (db) {
        batch.push(p);
        if (batch.length >= BATCH_SIZE) {
          flushBatch();
          if (inserted % 100000 < BATCH_SIZE) {
            log('  обработано ' + inserted.toLocaleString('ru-RU') + ' задач · дубликатов ' + duplicates + ' · невалидных ' + invalid);
          }
        }
      }

      if (needPacks && isPackEligible(p)) {
        const band = bandForRating(p.rating);
        if (band) {
          eligiblePack += 1;
          offerToReservoir(reservoirs, band, p);
        }
      }
    }
  });

  if (db) {
    flushBatch();
    setMeta(db, 'source_url', SOURCE_URL);
    setMeta(db, 'source_file', path.basename(sourceFile));
    setMeta(db, 'source_bytes', fs.statSync(sourceFile).size);
    setMeta(db, 'etag', remoteHead && remoteHead.etag || '');
    setMeta(db, 'last_modified', remoteHead && remoteHead.lastModified || '');
    setMeta(db, 'imported_at', new Date().toISOString());
    setMeta(db, 'count', inserted);
    setMeta(db, 'duplicates', duplicates);
    setMeta(db, 'invalid', invalid);
    setMeta(db, 'total_lines', lines);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    db.close();
    log('SQLite готов: ' + dbPath + ' (' + fmtBytes(fs.statSync(dbPath).size) + ')');
    log('  уникальных задач: ' + inserted.toLocaleString('ru-RU') + ' · дубликатов: ' + duplicates.toLocaleString('ru-RU') + ' · невалидных: ' + invalid.toLocaleString('ru-RU') + ' · строк: ' + lines.toLocaleString('ru-RU'));
  }

  if (needPacks) {
    log('Собираю статические паки (кандидатов после фильтра качества: ' + eligiblePack.toLocaleString('ru-RU') + ')…');
    const manifest = writePacks(packsDir, reservoirs, { totalLines });
    log('Готово. Задач в паках: ' + manifest.count + ' · время импорта: ' + ((Date.now() - t0) / 1000).toFixed(1) + ' с');
  }
}

main().catch((err) => {
  console.error('\nОшибка импорта: ' + (err && err.stack ? err.stack : err));
  process.exit(1);
});
