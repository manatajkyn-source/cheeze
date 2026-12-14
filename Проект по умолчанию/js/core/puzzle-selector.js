/*
 * cheeze. core / puzzle-selector (PuzzleSelector)
 * Взвешенный выбор следующей задачи среди кандидатов репозитория.
 *
 * Стартовые веса (настраиваются):
 *   40% — подходящая сложность;
 *   30% — развитие слабых сторон (темы с ошибками);
 *   20% — разнообразие (штраф за недавние темы);
 *   10% — новые задачи (ранее не виденные).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./themes'));
  } else {
    root.CheezeCore = root.CheezeCore || {};
    root.CheezeCore.selector = factory(root.CheezeCore.themes);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Themes) {
  'use strict';

  var DEFAULT_WEIGHTS = { difficulty: 0.4, weakness: 0.3, variety: 0.2, novelty: 0.1 };
  var UNSEEN_WEAKNESS = 0.35 / 1.5;
  var WEAKNESS_SCALE = 0.7;
  var RECENT_BASE_PENALTY = 0.34;
  var RECENT_DECAY = 0.72;

  function clamp01(x) {
    return Math.max(0, Math.min(1, x));
  }

  /** Приводит веса к сумме 1; при некорректных значениях возвращает стартовые. */
  function normalizeWeights(weights) {
    var src = weights || {};
    var out = {};
    var sum = 0;
    ['difficulty', 'weakness', 'variety', 'novelty'].forEach(function (key) {
      var v = Number(src[key]);
      if (!isFinite(v) || v < 0) v = DEFAULT_WEIGHTS[key];
      out[key] = v;
      sum += v;
    });
    if (sum <= 0) {
      out = Object.assign({}, DEFAULT_WEIGHTS);
      sum = 1;
    }
    Object.keys(out).forEach(function (key) { out[key] = out[key] / sum; });
    return out;
  }

  /** Темы, которые не встречались в последних решениях (для контекста). */
  function recentPuzzleIds(history, count) {
    var arr = (history || []).slice(-(count || 6)).map(function (h) { return h.id; });
    return arr;
  }

  /**
   * Оценка одной задачи 0..1 по четырём компонентам.
   * @param {object} puzzle
   * @param {object} ctx { targetRating, spread, themeWeights, recentThemes, seen, solved, allowSeen, lastId }
   * @param {object} weights
   */
  function scorePuzzle(puzzle, ctx, weights) {
    ctx = ctx || {};
    var w = normalizeWeights(weights);
    var exclude = false;

    if (ctx.lastId && puzzle.id === ctx.lastId) exclude = true;
    if (!ctx.allowSeen && ctx.solved && ctx.solved[puzzle.id]) exclude = true;
    if (exclude) {
      return { total: -Infinity, excluded: true, parts: { difficulty: 0, weakness: 0, variety: 0, novelty: 0 } };
    }

    var target = Number(ctx.targetRating);
    if (!isFinite(target)) target = 900;
    var spread = Number(ctx.spread) > 0 ? Number(ctx.spread) : 240;
    var dist = Math.abs((Number(puzzle.rating) || 0) - target) / spread;
    var difficulty = clamp01(1 - dist);

    var themeMap = ctx.themeWeights || {};
    var skill = Themes.skillThemes(puzzle.themes || []);
    var rawWeak;
    if (!skill.length) {
      rawWeak = UNSEEN_WEAKNESS;
    } else {
      var sum = 0;
      for (var i = 0; i < skill.length; i++) {
        var val = themeMap[skill[i]];
        sum += typeof val === 'number' ? val : UNSEEN_WEAKNESS;
      }
      rawWeak = sum / skill.length;
    }
    var weakness = clamp01(rawWeak / WEAKNESS_SCALE);

    var recent = ctx.recentThemes || [];
    var penalty = 0;
    var themes = puzzle.themes || [];
    for (var t = 0; t < themes.length; t++) {
      for (var age = 0; age < recent.length; age++) {
        if (recent[age] === themes[t]) {
          penalty += RECENT_BASE_PENALTY * Math.pow(RECENT_DECAY, age);
        }
      }
    }
    var variety = clamp01(1 - penalty);

    var novelty = ctx.seen && ctx.seen[puzzle.id] ? 0 : 1;

    var parts = { difficulty: difficulty, weakness: weakness, variety: variety, novelty: novelty };
    var total = w.difficulty * difficulty + w.weakness * weakness + w.variety * variety + w.novelty * novelty;
    return { total: total, excluded: false, parts: parts };
  }

  /**
   * Выбирает задачу из кандидатов.
   * Если все кандидаты уже решены, повторяет выбор с allowSeen (без последней задачи).
   * @param {Array<object>} candidates
   * @param {object} context
   * @param {object} [weights]
   * @param {function} [rng] источник случайности 0..1 (для тестов)
   */
  function pickPuzzle(candidates, context, weights, rng) {
    var list = Array.isArray(candidates) ? candidates : [];
    if (!list.length) return null;
    var ctx = Object.assign({}, context || {});
    var w = normalizeWeights(weights || context && context.weights);
    var rnd = typeof rng === 'function' ? rng : Math.random;

    function rank() {
      var scored = [];
      for (var i = 0; i < list.length; i++) {
        var s = scorePuzzle(list[i], ctx, w);
        if (!s.excluded) scored.push({ puzzle: list[i], score: s.total, parts: s.parts });
      }
      scored.sort(function (a, b) {
        return (b.score - a.score) || String(a.puzzle.id).localeCompare(String(b.puzzle.id));
      });
      return scored;
    }

    var scored = rank();
    if (!scored.length && !ctx.allowSeen) {
      ctx.allowSeen = true;
      scored = rank();
    }
    if (!scored.length) return null;

    // Небольшая вариативность: выбираем из лучших трёх с весами, близкими к их оценкам.
    var top = scored.slice(0, Math.min(3, scored.length));
    var lowest = top[top.length - 1].score;
    var weightsArr = top.map(function (item) {
      return Math.max(0.03, item.score - lowest + 0.05);
    });
    var totalW = weightsArr.reduce(function (a, b) { return a + b; }, 0);
    var roll = Math.max(0, Math.min(0.999999, Number(rnd()) || 0)) * totalW;
    var acc = 0;
    var chosen = top[0];
    for (var k = 0; k < top.length; k++) {
      acc += weightsArr[k];
      if (roll <= acc) { chosen = top[k]; break; }
    }

    return {
      puzzle: chosen.puzzle,
      score: chosen.score,
      parts: chosen.parts,
      ranked: top.map(function (item) {
        return { id: item.puzzle.id, score: item.score, parts: item.parts };
      }),
      weights: w
    };
  }

  return {
    DEFAULT_WEIGHTS: DEFAULT_WEIGHTS,
    normalizeWeights: normalizeWeights,
    recentPuzzleIds: recentPuzzleIds,
    scorePuzzle: scorePuzzle,
    pickPuzzle: pickPuzzle
  };
});
