/*
 * cheeze. / проверка сборки
 * Проверяет синтаксис всех JS-файлов, SVG-фигур, ядро (правила, задачи Lichess,
 * рейтинг, колесо, адаптивный подбор), статические паки и локальную SQLite-базу.
 *
 * Запуск: npm run build   (или node tools/check-build.js)
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
let failed = 0;

function ok(message) { console.log('  ok   ' + message); }
function fail(message) { failed++; console.error('  FAIL ' + message); }
function read(relative) { return fs.readFileSync(path.join(ROOT, relative), 'utf8'); }

function checkSyntax(relative) {
  try {
    new vm.Script(read(relative), { filename: relative });
    ok('синтаксис ' + relative);
  } catch (error) {
    fail(relative + ': ' + error.message);
  }
}

function expect(condition, message) {
  if (condition) ok(message); else fail(message);
}

/* ------------------------------------------------------------------ */
/* 1. Синтаксис                                                        */
/* ------------------------------------------------------------------ */

console.log('\nСинтаксис JavaScript');
[
  'js/core/rules.js',
  'js/core/themes.js',
  'js/core/rating-system.js',
  'js/core/game-session.js',
  'js/core/puzzle-repository.js',
  'js/core/progress.js',
  'js/core/achievements.js',
  'js/core/adaptive-engine.js',
  'js/core/puzzle-selector.js',
  'js/core/index.js',
  'js/ui/board-view.js',
  'js/ui/progress-wheel.js',
  'js/ui/sound.js',
  'js/ui/rewards.js',
  'js/app.js',
  'tools/import-lichess-puzzles.js',
  'tools/serve.js'
].forEach(checkSyntax);

/* ------------------------------------------------------------------ */
/* 2. SVG-фигуры                                                       */
/* ------------------------------------------------------------------ */

console.log('\nSVG-фигуры');
let svgOk = 0;
'KQRBNP'.split('').forEach((type) => {
  ['w', 'b'].forEach((color) => {
    const name = color + type;
    const file = 'assets/pieces/' + name + '.svg';
    try {
      const svg = read(file);
      if (!/<svg[\s>]/i.test(svg)) throw new Error('нет тега <svg>');
      svgOk++;
    } catch (error) {
      fail(file + ': ' + error.message);
    }
  });
});
if (svgOk === 12) ok('12 SVG-фигур Cburnett на месте');

/* ------------------------------------------------------------------ */
/* 3. Ядро                                                             */
/* ------------------------------------------------------------------ */

console.log('\nЯдро: правила, задачи Lichess, рейтинг, подбор');
const core = require(path.join(ROOT, 'js/core/index.js'));
const { rules, progress, rating, gameSession, puzzles, adaptive, selector, themes, achievements } = core;

const start = rules.parseFen(rules.START_FEN);
expect(rules.perft(start, 1) === 20 && rules.perft(start, 2) === 400, 'perft(1)=20, perft(2)=400');
const kiwipete = rules.parseFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
expect(rules.perft(kiwipete, 3) === 97862, 'Kiwipete perft(3)=97 862');

const REAL_ROWS = [
  '00008,r6k/pp2r2p/4Rp1Q/3p4/8/1N1P2R1/PqP2bPP/7K b - - 0 24,f2g3 e6e7 b2b1 b3c1 b1c1 h6c1,1866,76,95,10675,crushing hangingPiece long middlegame,https://lichess.org/game/787zsVup/black#48,,',
  '0000D,5rk1/1p3ppp/pq3b2/8/8/1P1Q1N2/P4PPP/3R2K1 w - - 2 27,d3d6 f8d8 d6d8 f6d8,1460,75,96,37953,advantage endgame short,https://lichess.org/game/F8M8OS71#53,,',
  '0000H,r4rk1/pp3ppp/8/2bqp2b/3N4/P2Bn2P/1PPN1P2/R1BQ1RK1 w - - 1 15,d1h5 d5g2,916,78,100,127,mate mateIn1 middlegame oneMove,https://lichess.org/game/EwHRkfas#29,French_Defense French_Defense_Tarrasch_Variation,'
];
const real = REAL_ROWS.map(puzzles.parseCsvLine).filter(Boolean);
expect(real.length === 3 && real.every((p) => puzzles.validatePuzzle(p)), 'реальные задачи Lichess (CC0) разбираются и валидны');

function playSolution(session) {
  let guard = 0;
  while (session.status === 'playing' && guard++ < 30) {
    const exp = session.expected();
    if (!exp) {
      const rr = session.applyReply();
      if (!rr) break;
      if (rr.solved) break;
      continue;
    }
    const mv = gameSession.findMoveByUci(session.state, exp.uci, session.legalMoves());
    if (!mv) return false;
    const res = session.attempt(mv);
    if (!res.correct) return false;
    if (res.solved) break;
    const after = session.applyReply();
    if (!after || !after.correct) return false;
    if (after.solved) break;
  }
  return session.status === 'solved';
}

const solvedAll = real.every((p) => {
  const s = gameSession.createSession(p);
  return s && s.setup.uci === p.moves[0] && s.solverColor !== s.startState.turn && playSolution(s);
});
expect(solvedAll, 'все проверочные задачи решаются сессией (первый ход — соперника)');

const sTest = gameSession.createSession(real[2]);
const wrongMove = sTest.legalMoves().find((m) => gameSession.moveToUci(8, m) !== 'd5g2' && !m.promo);
const wrongRes = sTest.attempt(wrongMove);
expect(wrongRes.correct === false && wrongRes.expected.san === 'Qg2#' && sTest.status === 'playing', 'неверный ход отклоняется, правильный ход показывается (Qg2#)');

const badPuzzle = puzzles.normalizePuzzle({ id: 'bad', fen: real[2].fen, moves: 'd1h5 d5g9', rating: 916, themes: '' });
expect(!puzzles.validatePuzzle(badPuzzle), 'битая линия (нелегальный/некорректный UCI) отсекается');

// Материалы и колесо
const expectedMaterials = ['graphite', 'iron', 'steel', 'aluminum', 'titanium', 'silver', 'gold', 'platinum', 'diamond'];
expect(rating.MATERIALS.map((m) => m.id).join() === expectedMaterials.join(), '9 материалов в правильном порядке');
expect([0, 249, 250, 500, 750, 1000, 1250, 1500, 1750, 1999, 2000, 3000].every((r, i) =>
  rating.materialFor(r).id === [expectedMaterials[0], expectedMaterials[0], expectedMaterials[1], expectedMaterials[2],
    expectedMaterials[3], expectedMaterials[4], expectedMaterials[5], expectedMaterials[6], expectedMaterials[7],
    expectedMaterials[7], expectedMaterials[8], expectedMaterials[8]][i]), 'границы материалов: 0/250/500/…/2000, Diamond с 2000');
const stageCases = [[0, 0], [1, 1], [31, 1], [32, 2], [63, 3], [125, 4], [187, 6], [188, 7], [219, 8], [249, 8], [250, 0], [262, 1]];
expect(stageCases.every(([r, n]) => rating.activeStages(r) === n), 'восемь этапов колеса активируются по реальному проценту диапазона');
const dIron = rating.diff(240, 262);
const dDiamond = rating.diff(1980, 2010);
expect(dIron.materialChanged && dIron.materialAfter.id === 'iron' && dDiamond.diamondUnlocked && rating.nextMaterial(2000) === null,
  'переход Iron на 250 и открытие Diamond на 2000');

// Рейтинг и калибровка
const win = rating.updateRating(900, 900, true, false);
const loss = rating.updateRating(900, 900, false, false);
expect(win.delta > 0 && loss.delta < 0 && rating.updateRating(0, 900, false, false).rating === 0 && rating.updateRating(3000, 400, true, false).rating === 3000,
  'рейтинг растёт за верное решение, снижается за ошибку и ограничен 0…3000');

let calP = progress.defaults();
let calRes = null;
for (let i = 0; i < 8; i++) {
  const pz = puzzles.normalizePuzzle({ id: 'cal-' + i, fen: real[2].fen, moves: real[2].moves, rating: 916, themes: real[2].themes });
  calRes = adaptive.applyResult(calP, pz, true, { rated: true });
  calP = calRes.progress;
}
expect(calRes.calibration.justFinished && calP.calibration.done && calP.calibration.step === 8 && calP.rating > 250 && calP.rating < 1000 && calP.solved === 8,
  'калибровка: 8 задач, рейтинг ' + calP.rating + ', сила ' + Math.round(calP.skill) + ', калибровка завершена');
const tr = adaptive.targetRange(calP);
expect(!tr.calibrating && tr.target === calP.rating + 180 && tr.min === Math.max(300, tr.target - 210), 'после калибровки диапазон задач следует за рейтингом (+180)');

let trainP = progress.defaults();
const trainRes = adaptive.applyResult(trainP, real[0], true, { rated: false, mode: 'training' });
expect(trainRes.progress.rating === 0 && trainRes.rating.delta === 0 && trainRes.progress.solved === 1 && trainRes.progress.calibration.done === false,
  'тренировка не меняет рейтинг и калибровку, но учитывает статистику');

// Миграция старого сохранения
const legacy = progress.normalize({ version: 3, rating: 800, xp: 100, settings: { sound: false, effects: false }, achievements: { spark: 2 } });
expect(legacy.version === 4 && legacy.rating === 0 && legacy.calibration.done === false && legacy.settings.sound === false && legacy.settings.effects === false && legacy.achievements.spark === 2,
  'старое сохранение v3 мигрирует: настройки и достижения сохранены, рейтинг стартует с 0');

// Селектор
const memRepo = puzzles.createMemoryRepository(real);
const pool = [
  puzzles.normalizePuzzle({ id: 'near', fen: real[2].fen, moves: real[2].moves, rating: 900, themes: 'fork middlegame' }),
  puzzles.normalizePuzzle({ id: 'far', fen: real[2].fen, moves: real[2].moves, rating: 1600, themes: 'pin middlegame' }),
  puzzles.normalizePuzzle({ id: 'seen', fen: real[2].fen, moves: real[2].moves, rating: 905, themes: 'fork middlegame' }),
  puzzles.normalizePuzzle({ id: 'done', fen: real[2].fen, moves: real[2].moves, rating: 900, themes: 'fork middlegame' })
];
const pick = selector.pickPuzzle(pool, {
  targetRating: 900, spread: 250, themeWeights: { fork: 0.8, pin: 0.1 }, recentThemes: [],
  seen: { seen: 1 }, solved: { done: 1 }
}, null, () => 0);
expect(pick.puzzle.id === 'near' && selector.DEFAULT_WEIGHTS.difficulty === 0.4 && selector.DEFAULT_WEIGHTS.weakness === 0.3 && selector.DEFAULT_WEIGHTS.variety === 0.2 && selector.DEFAULT_WEIGHTS.novelty === 0.1,
  'селектор: веса 40/30/20/10, выбирает подходящую новую задачу и слабую тему');
const repeated = selector.pickPuzzle([pool[0], pool[1]], {
  targetRating: 900, spread: 250, themeWeights: { fork: 0.8, pin: 0.1 }, recentThemes: ['fork'], seen: {}, solved: {}
}, null, () => 0);
expect(selector.scorePuzzle(pool[0], { targetRating: 900, spread: 250, themeWeights: {}, recentThemes: ['fork'], seen: {}, solved: {} }).parts.variety < 1,
  'селектор штрафует недавно повторявшуюся тему (выбор: ' + repeated.puzzle.id + ')');
memRepo.query({ ratingMin: 1000, ratingMax: 2000, limit: 10 }).then((rows) => {
  expect(rows.length === 2 && rows.every((r) => r.rating >= 1000 && r.rating <= 2000), 'memory-репозиторий: фильтр по рейтингу (2 задачи)');
  afterAsync();
}).catch((err) => { fail('memory-репозиторий: ' + err.message); afterAsync(); });

function afterAsync() {
  checkPacks();
  checkDatabase();
  finishBuild();
}

/* ------------------------------------------------------------------ */
/* 4. Статические паки                                                 */
/* ------------------------------------------------------------------ */

function checkPacks() {
  console.log('\nСтатические паки Lichess');
  const manifestPath = path.join(ROOT, 'data', 'puzzles', 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    fail('нет data/puzzles/manifest.json — выполните node tools/import-lichess-puzzles.js');
    return;
  }
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); } catch (err) { fail('manifest.json: ' + err.message); return; }
  expect(manifest.source === 'lichess_db_puzzle' && manifest.license === 'CC0', 'manifest: источник lichess_db_puzzle, лицензия CC0');
  expect(Array.isArray(manifest.shards) && manifest.shards.length >= 4 && manifest.count > 10000, 'manifest: шардов ' + (manifest.shards && manifest.shards.length) + ', задач ' + manifest.count);

  const ids = new Set();
  let total = 0;
  let invalid = 0;
  let dup = 0;
  let badRows = 0;
  const t0 = Date.now();
  for (const shard of manifest.shards || []) {
    const file = path.join(ROOT, 'data', 'puzzles', shard.file);
    let pack;
    try { pack = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (err) { fail('пак ' + shard.file + ': ' + err.message); continue; }
    const rows = pack && pack.rows;
    if (!Array.isArray(rows) || rows.length !== shard.count) { fail('пак ' + shard.file + ': строк ' + (rows && rows.length) + ', ожидалось ' + shard.count); continue; }
    for (const row of rows) {
      const p = puzzles.expandCompact(row);
      if (!p || !puzzles.isStructurallyValid(p)) { badRows++; continue; }
      if (ids.has(p.id)) dup++;
      ids.add(p.id);
      total++;
      if (!puzzles.validatePuzzle(p)) invalid++;
    }
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  expect(total === manifest.count, 'паки: всего строк ' + total + ' = manifest.count ' + manifest.count);
  expect(badRows === 0, 'паки: структурно битых строк ' + badRows);
  expect(dup === 0, 'паки: дубликатов PuzzleId ' + dup);
  expect(invalid === 0, 'паки: все ' + total + ' задач проходят проверку FEN и легальности линии (' + secs + ' с)');
  const manifestDup = new Set((manifest.shards || []).map((s) => s.file));
  expect(manifestDup.size === (manifest.shards || []).length, 'паки: файлы шардов уникальны');
}

/* ------------------------------------------------------------------ */
/* 5. Локальная SQLite-база                                             */
/* ------------------------------------------------------------------ */

function defaultDbPath() {
  if (process.env.CHEEZE_DATA_DIR) return path.join(path.resolve(process.env.CHEEZE_DATA_DIR), 'puzzles.sqlite');
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) return path.join(process.env.LOCALAPPDATA, 'cheeze', 'puzzles.sqlite');
  return path.join(os.homedir(), '.cache', 'cheeze', 'puzzles.sqlite');
}

function checkDatabase() {
  console.log('\nЛокальная база Lichess (SQLite)');
  const dbPath = defaultDbPath();
  if (!fs.existsSync(dbPath)) {
    console.log('  note база не найдена (' + dbPath + ') — проверка SQLite пропущена; паки работают без неё');
    return;
  }
  try {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const count = db.prepare('SELECT COUNT(*) AS c FROM puzzles').get().c;
    const meta = {};
    db.prepare('SELECT key, value FROM meta').all().forEach((r) => { meta[r.key] = r.value; });
    const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='puzzles'").all().map((r) => r.name);
    expect(count > 6000000, 'в SQLite ' + count.toLocaleString('ru-RU') + ' задач (ожидается больше 6 млн)');
    expect(indexes.indexOf('idx_puzzles_rating') !== -1, 'индекс по рейтингу на месте: ' + indexes.join(', '));
    expect(meta.source_url && meta.imported_at && meta.etag !== undefined, 'метаданные импорта: ' + meta.imported_at + ' · ETag ' + (meta.etag || '—'));

    const probeStmt = db.prepare('SELECT id, fen, moves, rating, rd, popularity, plays, themes, game_url, opening_tags, daily_date FROM puzzles WHERE rating BETWEEN ? AND ? ORDER BY RANDOM() LIMIT 25');
    const rows = probeStmt.all(800, 2200);
    let valid = 0;
    for (const r of rows) {
      const p = puzzles.normalizePuzzle({
        id: r.id, fen: r.fen, moves: r.moves, rating: r.rating, ratingDeviation: r.rd, popularity: r.popularity,
        plays: r.plays, themes: r.themes, gameUrl: r.game_url, openingTags: r.opening_tags, dailyDate: r.daily_date
      });
      if (puzzles.validatePuzzle(p)) {
        const s = gameSession.createSession(p);
        if (s && playSolution(s)) valid++;
      }
    }
    expect(rows.length === 25 && valid === 25, 'выборка из 25 случайных задач SQLite решается полностью (' + valid + '/25)');

    const themesSample = db.prepare("SELECT id, moves, themes FROM puzzles WHERE themes LIKE '% mateIn1 %' AND rating BETWEEN 900 AND 1100 LIMIT 200").all();
    expect(themesSample.length > 20 && themesSample.every((r) => r.moves.split(' ').length >= 2 && r.moves.split(' ').length <= 15 && r.moves.split(' ').length % 2 === 0),
      'выборка по теме mateIn1: ' + themesSample.length + ' задач, у всех чётная длина линии (ходы соперника + решающего)');
    db.close();
  } catch (err) {
    fail('SQLite ' + dbPath + ': ' + err.message);
  }
}

/* ------------------------------------------------------------------ */

function finishBuild() {
  console.log('');
  if (failed) {
    console.error('Сборка не прошла: ' + failed + ' проблем(ы).');
    process.exit(1);
  }
  console.log('Сборка прошла: синтаксис, SVG, ядро, паки и база в порядке.');
}
