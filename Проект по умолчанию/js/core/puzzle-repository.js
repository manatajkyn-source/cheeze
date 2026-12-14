/*
 * cheeze. core / puzzle-repository
 * PuzzleRepository: единый интерфейс к базе задач Lichess.
 *
 * Три адаптера с одинаковым контрактом query(filters) → Promise<Puzzle[]>:
 *   • createPackRepository  — статические сжатые паки (data/puzzles/*.json), офлайн/Cloudflare;
 *   • createApiRepository   — локальный сервер на SQLite (полная база 6,2 млн задач);
 *   • createMemoryRepository — массив задач в памяти (тесты и встроенные наборы).
 *
 * Формат строки Lichess CSV:
 *   PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl,OpeningTags,DailyDate
 *
 * Компактный формат пака (массив из 11 полей):
 *   [id, fen, moves, rating, ratingDeviation, popularity, plays, themes, gameUrl, openingTags, dailyDate]
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./game-session'));
  } else {
    root.CheezeCore = root.CheezeCore || {};
    root.CheezeCore.puzzles = factory(root.CheezeCore.gameSession);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (gameSession) {
  'use strict';

  function splitList(value) {
    if (Array.isArray(value)) {
      return value.map(function (x) { return String(x == null ? '' : x).trim(); }).filter(Boolean);
    }
    return String(value == null ? '' : value).trim().split(/\s+/).filter(Boolean);
  }

  /** Приводит объект (из CSV, пака или API) к каноническому виду. */
  function normalizePuzzle(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var id = raw.id != null ? String(raw.id).trim() : '';
    var fen = raw.fen != null ? String(raw.fen).trim() : '';
    var moves = splitList(raw.moves).map(function (m) { return m.toLowerCase(); });
    var themes = splitList(raw.themes);
    if (!id || !fen || !moves.length) return null;
    return {
      id: id,
      fen: fen,
      moves: moves,
      rating: Math.max(0, Math.round(Number(raw.rating) || 0)),
      ratingDeviation: Math.max(0, Math.round(Number(raw.ratingDeviation != null ? raw.ratingDeviation : raw.rd) || 0)),
      popularity: Math.round(Number(raw.popularity) || 0),
      plays: Math.max(0, Math.round(Number(raw.plays != null ? raw.plays : raw.nbPlays) || 0)),
      themes: themes,
      gameUrl: String(raw.gameUrl || raw.url || ''),
      openingTags: splitList(raw.openingTags),
      dailyDate: String(raw.dailyDate || '')
    };
  }

  /** Строка CSV Lichess → объект задачи (null для заголовка и битых строк). */
  function parseCsvLine(line) {
    if (!line) return null;
    var text = String(line).trim();
    if (!text || text.indexOf('PuzzleId,') === 0) return null;
    var f = text.split(',');
    if (f.length < 8) return null;
    var p = normalizePuzzle({
      id: f[0],
      fen: f[1],
      moves: f[2],
      rating: Number(f[3]),
      ratingDeviation: Number(f[4]),
      popularity: Number(f[5]),
      plays: Number(f[6]),
      themes: f[7],
      gameUrl: f[8] || '',
      openingTags: f[9] || '',
      dailyDate: f[10] || ''
    });
    return p;
  }

  /** Быстрая структурная проверка (без перебора легальных ходов). */
  function isStructurallyValid(p) {
    if (!p || !p.id || !p.fen || !Array.isArray(p.moves) || p.moves.length < 2) return false;
    if (!(p.rating >= 300 && p.rating <= 3500)) return false;
    if (p.fen.split(' ').length < 4) return false;
    for (var i = 0; i < p.moves.length; i++) {
      if (!gameSession.UCI_RE.test(p.moves[i])) return false;
    }
    return true;
  }

  /** Полная проверка: FEN 8×8 и каждый ход линии легален. */
  function validatePuzzle(p) {
    var norm = normalizePuzzle(p);
    if (!norm || !isStructurallyValid(norm)) return false;
    return gameSession.validatePuzzle(norm);
  }

  function compactPuzzle(p) {
    var n = normalizePuzzle(p);
    if (!n) return null;
    return [
      n.id, n.fen, n.moves.join(' '), n.rating, n.ratingDeviation, n.popularity, n.plays,
      n.themes.join(' '), n.gameUrl, n.openingTags.join(' '), n.dailyDate
    ];
  }

  function expandCompact(row) {
    if (!Array.isArray(row)) return normalizePuzzle(row);
    return normalizePuzzle({
      id: row[0], fen: row[1], moves: row[2], rating: row[3], ratingDeviation: row[4],
      popularity: row[5], plays: row[6], themes: row[7], gameUrl: row[8],
      openingTags: row[9], dailyDate: row[10] || ''
    });
  }

  function normalizeQuery(filters) {
    filters = filters || {};
    var min = Number(filters.ratingMin);
    var max = Number(filters.ratingMax);
    if (!isFinite(min)) min = 0;
    if (!isFinite(max)) max = 3000;
    if (min > max) { var t = min; min = max; max = t; }
    var limit = Math.round(Number(filters.limit) || 120);
    limit = Math.max(1, Math.min(300, limit));
    return {
      ratingMin: Math.max(0, Math.round(min)),
      ratingMax: Math.max(0, Math.round(max)),
      themesAny: splitList(filters.themesAny),
      themesAll: splitList(filters.themesAll),
      limit: limit
    };
  }

  function toLookup(ids) {
    var lookup = {};
    if (!ids) return lookup;
    if (Array.isArray(ids)) {
      for (var i = 0; i < ids.length; i++) lookup[ids[i]] = 1;
    } else if (typeof ids.forEach === 'function') {
      ids.forEach(function (id) { lookup[id] = 1; });
    } else {
      Object.keys(ids).forEach(function (id) { if (ids[id]) lookup[id] = 1; });
    }
    return lookup;
  }

  function matchesQuery(p, q, excludeLookup) {
    if (p.rating < q.ratingMin || p.rating > q.ratingMax) return false;
    if (excludeLookup && excludeLookup[p.id]) return false;
    if (q.themesAll.length) {
      for (var i = 0; i < q.themesAll.length; i++) {
        if (p.themes.indexOf(q.themesAll[i]) === -1) return false;
      }
    }
    if (q.themesAny.length) {
      var ok = false;
      for (var j = 0; j < q.themesAny.length; j++) {
        if (p.themes.indexOf(q.themesAny[j]) !== -1) { ok = true; break; }
      }
      if (!ok) return false;
    }
    return true;
  }

  /** Случайная выборка до limit задач (частичная тасовка Фишера — Йетса). */
  function sampleList(pool, limit, rng) {
    var rnd = typeof rng === 'function' ? rng : Math.random;
    var arr = pool.slice();
    var n = Math.min(limit, arr.length);
    for (var i = 0; i < n; i++) {
      var j = i + Math.floor(rnd() * (arr.length - i));
      var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr.slice(0, n);
  }

  function createMemoryRepository(list, opts) {
    opts = opts || {};
    var items = (list || []).map(normalizePuzzle).filter(Boolean);
    return {
      kind: 'memory',
      query: function (filters) {
        var q = normalizeQuery(filters);
        var exclude = toLookup(filters && filters.excludeIds);
        var pool = items.filter(function (p) { return matchesQuery(p, q, exclude); });
        return Promise.resolve(sampleList(pool, q.limit, opts.random));
      },
      all: function () { return items.slice(); }
    };
  }

  /**
   * Репозиторий статических паков.
   * opts.baseUrl — папка с manifest.json и pack-*.json (по умолчанию 'data/puzzles/').
   */
  function createPackRepository(opts) {
    opts = opts || {};
    var baseUrl = opts.baseUrl || 'data/puzzles/';
    if (baseUrl.charAt(baseUrl.length - 1) !== '/') baseUrl += '/';
    var fetchImpl = opts.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    var manifestPromise = null;
    var manifestData = null;
    var shardCache = {};

    function getManifest() {
      if (!manifestPromise) {
        manifestPromise = Promise.resolve().then(function () {
          if (!fetchImpl) throw new Error('fetch недоступен');
          return fetchImpl(baseUrl + 'manifest.json', { cache: 'no-cache' });
        }).then(function (res) {
          if (!res.ok) throw new Error('Не удалось загрузить manifest.json (' + res.status + ')');
          return res.json();
        }).then(function (data) {
          manifestData = data;
          return data;
        });
        manifestPromise.catch(function () { manifestPromise = null; });
      }
      return manifestPromise;
    }

    function loadShard(shard) {
      var file = typeof shard === 'string' ? shard : shard.file;
      if (!shardCache[file]) {
        shardCache[file] = Promise.resolve().then(function () {
          if (!fetchImpl) throw new Error('fetch недоступен');
          return fetchImpl(baseUrl + file);
        }).then(function (res) {
          if (!res.ok) throw new Error('Не удалось загрузить ' + file + ' (' + res.status + ')');
          return res.json();
        }).then(function (pack) {
          var rows = Array.isArray(pack) ? pack : (pack.rows || []);
          return rows.map(expandCompact).filter(Boolean);
        });
        shardCache[file].catch(function () { delete shardCache[file]; });
      }
      return shardCache[file];
    }

    function overlappingShards(manifest, q) {
      var list = (manifest.shards || []).filter(function (sh) {
        var shMin = Number(sh.min) || 0;
        var shMax = sh.max === undefined ? 3000 : Number(sh.max);
        return shMax >= q.ratingMin && shMin <= q.ratingMax;
      });
      return list.length ? list : (manifest.shards || []);
    }

    function query(filters) {
      var q = normalizeQuery(filters);
      var exclude = toLookup(filters && filters.excludeIds);
      return getManifest().then(function (manifest) {
        var list = overlappingShards(manifest, q);
        return Promise.all(list.map(loadShard));
      }).then(function (shardLists) {
        var pool = [];
        for (var i = 0; i < shardLists.length; i++) {
          var arr = shardLists[i];
          for (var j = 0; j < arr.length; j++) {
            if (matchesQuery(arr[j], q, exclude)) pool.push(arr[j]);
          }
        }
        return sampleList(pool, q.limit, opts.random);
      });
    }

    /** Прогревает кэш шардов, пересекающихся с диапазоном рейтинга. */
    function warm(filters) {
      var q = normalizeQuery(filters);
      return getManifest().then(function (manifest) {
        return Promise.all(overlappingShards(manifest, q).map(loadShard));
      }).then(function () { return true; });
    }

    function getById(id) {
      return getManifest().then(function (manifest) {
        return Promise.all((manifest.shards || []).map(loadShard));
      }).then(function (lists) {
        for (var i = 0; i < lists.length; i++) {
          for (var j = 0; j < lists[i].length; j++) {
            if (lists[i][j].id === id) return lists[i][j];
          }
        }
        return null;
      });
    }

    function getManifestInfo() {
      return getManifest().then(function (m) { return manifestData || m; });
    }

    return {
      kind: 'pack',
      query: query,
      warm: warm,
      getById: getById,
      manifest: getManifestInfo,
      baseUrl: baseUrl
    };
  }

  /**
   * Репозиторий локального API (tools/serve.js + SQLite).
   * opts.baseUrl — '' (тот же origin) или адрес сервера.
   */
  function createApiRepository(opts) {
    opts = opts || {};
    var baseUrl = opts.baseUrl || '';
    if (baseUrl && baseUrl.charAt(baseUrl.length - 1) !== '/') baseUrl += '/';
    var fetchImpl = opts.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);

    function health() {
      if (!fetchImpl) return Promise.resolve(null);
      return fetchImpl(baseUrl + 'api/health', { cache: 'no-store' })
        .then(function (res) { return res.ok ? res.json() : null; })
        .catch(function () { return null; });
    }

    function query(filters) {
      var q = normalizeQuery(filters);
      var excludeIds = [];
      if (filters && filters.excludeIds) {
        if (Array.isArray(filters.excludeIds)) excludeIds = filters.excludeIds.slice(0, 300);
        else if (typeof filters.excludeIds === 'object') excludeIds = Object.keys(filters.excludeIds).slice(0, 300);
      }
      var body = {
        ratingMin: q.ratingMin,
        ratingMax: q.ratingMax,
        limit: q.limit,
        themesAny: q.themesAny,
        themesAll: q.themesAll,
        excludeIds: excludeIds
      };
      return Promise.resolve().then(function () {
        if (!fetchImpl) throw new Error('fetch недоступен');
        return fetchImpl(baseUrl + 'api/puzzles/query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
      }).then(function (res) {
        if (!res.ok) throw new Error('API задач вернул ошибку ' + res.status);
        return res.json();
      }).then(function (data) {
        return (data.puzzles || []).map(expandCompact).filter(Boolean);
      });
    }

    return { kind: 'api', query: query, health: health, baseUrl: baseUrl };
  }

  return {
    normalizePuzzle: normalizePuzzle,
    parseCsvLine: parseCsvLine,
    isStructurallyValid: isStructurallyValid,
    validatePuzzle: validatePuzzle,
    compactPuzzle: compactPuzzle,
    expandCompact: expandCompact,
    normalizeQuery: normalizeQuery,
    matchesQuery: matchesQuery,
    sampleList: sampleList,
    createMemoryRepository: createMemoryRepository,
    createPackRepository: createPackRepository,
    createApiRepository: createApiRepository
  };
});
