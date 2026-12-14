/*
 * cheeze. core / rating-system
 * Cheeze Rating, скрытая оценка силы, материалы и восемь этапов колеса.
 * Чистые функции без DOM и хранилища.
 *
 * Шкала: 0…3000. Каждые 250 рейтинга — новый материал:
 *   Graphite 0–249 · Iron 250–499 · Steel 500–749 · Aluminum 750–999
 *   Titanium 1000–1249 · Silver 1250–1499 · Gold 1500–1749
 *   Platinum 1750–1999 · Diamond 2000+
 * Внутри каждого диапазона — 8 этапов по 12,5 % (восемь элементов колеса).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CheezeCore = root.CheezeCore || {};
    root.CheezeCore.rating = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var LEVEL_SIZE = 250;
  var STAGES = 8;
  var RATING_MIN = 0;
  var RATING_MAX = 3000;
  var RATING_START = 0;
  var SKILL_START = 900;
  var SKILL_MIN = 250;
  var SKILL_MAX = 2900;
  var K_CALIBRATION = 56;
  var K_NORMAL = 32;
  var SKILL_K_CALIBRATION = 64;
  var SKILL_K_NORMAL = 28;
  var CALIBRATION_SIZE = 8;

  /*
   * Палитра материалов используется и ядром (названия, диапазоны),
   * и ProgressWheel (градиенты, блики, свечение).
   */
  var MATERIALS = [
    {
      id: 'graphite', name: 'Graphite', range: '0 — 249', min: 0,
      c0: '#7d828a', c1: '#5c6067', c2: '#40444a', c3: '#2a2d32', c4: '#17191c',
      hiCol: '#ffffff', hiOp: 0.26, gloss: 0.2, glowCol: '#9aa6b5', glowOp: 0.0, matte: true
    },
    {
      id: 'iron', name: 'Iron', range: '250 — 499', min: 250,
      c0: '#aab2bc', c1: '#7c838d', c2: '#585f69', c3: '#363b43', c4: '#1b1f24',
      hiCol: '#e2edfa', hiOp: 0.4, gloss: 0.34, glowCol: '#a9c2dc', glowOp: 0.16
    },
    {
      id: 'steel', name: 'Steel', range: '500 — 749', min: 500,
      c0: '#f2f5f8', c1: '#c8ced6', c2: '#979fa9', c3: '#626a74', c4: '#393f47',
      hiCol: '#ffffff', hiOp: 0.68, gloss: 0.5, glowCol: '#c8d9ea', glowOp: 0.2
    },
    {
      id: 'aluminum', name: 'Aluminum', range: '750 — 999', min: 750,
      c0: '#ffffff', c1: '#e4e6e9', c2: '#c7cace', c3: '#9ea3a9', c4: '#72767d',
      hiCol: '#ffffff', hiOp: 0.85, gloss: 0.3, glowCol: '#e6ecf2', glowOp: 0.2, matte: true
    },
    {
      id: 'titanium', name: 'Titanium', range: '1000 — 1249', min: 1000,
      c0: '#e6dfd4', c1: '#beb5a9', c2: '#948c81', c3: '#665f57', c4: '#3f3a34',
      hiCol: '#fff4e0', hiOp: 0.6, gloss: 0.44, glowCol: '#dccab0', glowOp: 0.2
    },
    {
      id: 'silver', name: 'Silver', range: '1250 — 1499', min: 1250,
      c0: '#ffffff', c1: '#f0f3f7', c2: '#cfd5dd', c3: '#9ca5b1', c4: '#6a7280',
      hiCol: '#ffffff', hiOp: 0.95, gloss: 0.58, glowCol: '#dfeaf8', glowOp: 0.26
    },
    {
      id: 'gold', name: 'Gold', range: '1500 — 1749', min: 1500,
      c0: '#fff1cf', c1: '#ebd196', c2: '#cda762', c3: '#9c7841', c4: '#634d29',
      hiCol: '#fff6de', hiOp: 0.82, gloss: 0.52, glowCol: '#e6c27a', glowOp: 0.3
    },
    {
      id: 'platinum', name: 'Platinum', range: '1750 — 1999', min: 1750,
      c0: '#ffffff', c1: '#f2f5f7', c2: '#d9dfe3', c3: '#aeb6bd', c4: '#7e868d',
      hiCol: '#ffffff', hiOp: 0.97, gloss: 0.68, glowCol: '#e8f3ff', glowOp: 0.3
    },
    {
      id: 'diamond', name: 'Diamond', range: '2000+', min: 2000,
      c0: '#ffffff', c1: '#f1faff', c2: '#d2e7f0', c3: '#9bbfce', c4: '#5d8293',
      hiCol: '#ffffff', hiOp: 1, gloss: 0.72, glowCol: '#c2e8f6', glowOp: 0.46, facet: true
    }
  ];

  var DIAMOND_ID = 'diamond';

  function clamp(value, min, max) {
    var n = Number(value);
    if (!isFinite(n)) return min;
    return Math.max(min, Math.min(max, n));
  }

  function clampRating(value) {
    return Math.round(clamp(Number(value) || 0, RATING_MIN, RATING_MAX));
  }

  function clampSkill(value) {
    return Math.round(clamp(Number(value) || SKILL_START, SKILL_MIN, SKILL_MAX));
  }

  /** Индекс уровня (каждые 250 рейтинга), может быть больше 8 после Diamond. */
  function levelIndex(rating) {
    return Math.floor(clampRating(rating) / LEVEL_SIZE);
  }

  /** Индекс материала 0..8: после 2000 всегда Diamond. */
  function materialIndex(rating) {
    return Math.min(levelIndex(rating), MATERIALS.length - 1);
  }

  function materialFor(rating) {
    return MATERIALS[materialIndex(rating)];
  }

  function materialById(id) {
    for (var i = 0; i < MATERIALS.length; i++) if (MATERIALS[i].id === id) return MATERIALS[i];
    return MATERIALS[0];
  }

  /** Прогресс внутри текущего диапазона 0..1. */
  function progressInLevel(rating) {
    var r = clampRating(rating);
    return (r % LEVEL_SIZE) / LEVEL_SIZE;
  }

  /** Сколько из восьми этапов текущего диапазона пройдено (0..8). */
  function activeStages(rating) {
    var p = progressInLevel(rating);
    if (p <= 0) return 0;
    return Math.min(STAGES, Math.ceil(p * STAGES - 1e-9));
  }

  /** Процент прохождения диапазона (целый, 0..100). */
  function percentInLevel(rating) {
    return Math.round(progressInLevel(rating) * 100);
  }

  /** Следующий материал после текущего или null для Diamond. */
  function nextMaterial(rating) {
    var idx = materialIndex(rating);
    return idx < MATERIALS.length - 1 ? MATERIALS[idx + 1] : null;
  }

  /** Сколько рейтинга осталось до следующего материала (0 для Diamond). */
  function ratingToNextMaterial(rating) {
    var r = clampRating(rating);
    var next = nextMaterial(r);
    if (!next) return 0;
    return next.min - r;
  }

  /** Ожидаемый счёт (0..1) по Эло: рейтинг игрока против рейтинга задачи. */
  function expectedScore(rating, puzzleRating) {
    var diff = (Number(puzzleRating) || 0) - (Number(rating) || 0);
    return 1 / (1 + Math.pow(10, diff / 400));
  }

  function kFactor(calibrating) {
    return calibrating ? K_CALIBRATION : K_NORMAL;
  }

  function skillKFactor(calibrating) {
    return calibrating ? SKILL_K_CALIBRATION : SKILL_K_NORMAL;
  }

  /**
   * Обновляет отображаемый Cheeze Rating после ответа.
   * @returns {{rating:number, delta:number, expected:number, k:number}}
   */
  function updateRating(rating, puzzleRating, correct, calibrating) {
    var before = clampRating(rating);
    var k = kFactor(calibrating);
    var expected = expectedScore(before, puzzleRating);
    var score = correct ? 1 : 0;
    var after = clampRating(before + k * (score - expected));
    return { rating: after, delta: after - before, expected: expected, k: k };
  }

  /** Обновляет скрытую оценку силы (используется для подбора сложности). */
  function updateSkill(skill, puzzleRating, correct, calibrating) {
    var before = clampSkill(skill);
    var k = skillKFactor(calibrating);
    var expected = expectedScore(before, puzzleRating);
    var next = before + k * ((correct ? 1 : 0) - expected);
    return clampSkill(next);
  }

  /**
   * Что изменилось на колесе между двумя рейтингами.
   * stagesActivated — индексы этапов нового диапазона (0..7), активированные при росте.
   */
  function diff(beforeRating, afterRating) {
    var before = clampRating(beforeRating);
    var after = clampRating(afterRating);
    var levelBefore = levelIndex(before);
    var levelAfter = levelIndex(after);
    var matBefore = materialFor(before);
    var matAfter = materialFor(after);
    var stagesBefore = activeStages(before);
    var stagesAfter = activeStages(after);
    var stagesActivated = [];

    if (levelBefore === levelAfter && after > before) {
      for (var i = stagesBefore; i < stagesAfter; i++) stagesActivated.push(i);
    }

    return {
      before: before,
      after: after,
      delta: after - before,
      levelBefore: levelBefore,
      levelAfter: levelAfter,
      levelsCompleted: levelAfter > levelBefore ? levelAfter - levelBefore : 0,
      levelChanged: levelAfter !== levelBefore,
      materialBefore: matBefore,
      materialAfter: matAfter,
      materialChanged: matBefore.id !== matAfter.id,
      materialUp: after > before && matBefore.id !== matAfter.id,
      stagesBefore: stagesBefore,
      stagesAfter: stagesAfter,
      stagesActivated: stagesActivated,
      diamondUnlocked: matAfter.id === DIAMOND_ID && matBefore.id !== DIAMOND_ID && after > before
    };
  }

  return {
    LEVEL_SIZE: LEVEL_SIZE,
    STAGES: STAGES,
    RATING_MIN: RATING_MIN,
    RATING_MAX: RATING_MAX,
    RATING_START: RATING_START,
    SKILL_START: SKILL_START,
    SKILL_MIN: SKILL_MIN,
    SKILL_MAX: SKILL_MAX,
    K_CALIBRATION: K_CALIBRATION,
    K_NORMAL: K_NORMAL,
    SKILL_K_CALIBRATION: SKILL_K_CALIBRATION,
    SKILL_K_NORMAL: SKILL_K_NORMAL,
    CALIBRATION_SIZE: CALIBRATION_SIZE,
    MATERIALS: MATERIALS,
    DIAMOND_ID: DIAMOND_ID,
    clamp: clamp,
    clampRating: clampRating,
    clampSkill: clampSkill,
    levelIndex: levelIndex,
    materialIndex: materialIndex,
    materialFor: materialFor,
    materialById: materialById,
    progressInLevel: progressInLevel,
    activeStages: activeStages,
    percentInLevel: percentInLevel,
    nextMaterial: nextMaterial,
    ratingToNextMaterial: ratingToNextMaterial,
    expectedScore: expectedScore,
    kFactor: kFactor,
    skillKFactor: skillKFactor,
    updateRating: updateRating,
    updateSkill: updateSkill,
    diff: diff
  };
});
