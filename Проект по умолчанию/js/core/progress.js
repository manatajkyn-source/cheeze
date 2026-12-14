/*
 * cheeze. core / progress (PlayerProgress)
 * Чистая модель прогресса игрока: без DOM, localStorage и Date.
 * Схема v4: рейтинг, скрытая оценка силы, калибровка, статистика,
 * темы, история решений, решённые задачи, достижения и настройки.
 *
 * Старые сохранения (v1–v3) нормализуются: настройки и достижения
 * сохраняются, прогресс новой игры начинается с чистого листа.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CheezeCore = root.CheezeCore || {};
    root.CheezeCore.progress = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = 4;
  var CALIBRATION_SIZE = 8;
  var HISTORY_LIMIT = 200;
  var SETTING_KEYS = ['sound', 'animations', 'lastMove', 'effects', 'haptics'];
  var RATING_START = 0;
  var SKILL_START = 900;

  function nonNegativeInt(value) {
    return Math.max(0, Math.floor(Number(value) || 0));
  }

  function clamp(value, min, max) {
    var n = Number(value);
    if (!isFinite(n)) return min;
    return Math.max(min, Math.min(max, n));
  }

  function defaults() {
    return {
      version: VERSION,
      rating: RATING_START,
      skill: SKILL_START,
      calibration: { done: false, step: 0, total: CALIBRATION_SIZE },
      answerStreak: 0,
      bestAnswerStreak: 0,
      attempts: 0,
      correct: 0,
      mistakes: 0,
      solved: 0,
      themes: {},
      history: [],
      seen: {},
      solvedIds: {},
      achievements: {},
      settings: { sound: true, animations: true, lastMove: true, effects: true, haptics: true }
    };
  }

  function clone(progress) {
    var p = progress || defaults();
    var themes = {};
    Object.keys(p.themes || {}).forEach(function (key) {
      var t = p.themes[key] || {};
      themes[key] = {
        attempts: nonNegativeInt(t.attempts),
        correct: nonNegativeInt(t.correct),
        mistakes: nonNegativeInt(t.mistakes)
      };
    });
    var history = (p.history || []).map(function (h) {
      return {
        id: h.id,
        rating: Number(h.rating) || 0,
        themes: Array.isArray(h.themes) ? h.themes.slice() : [],
        correct: !!h.correct,
        chosen: h.chosen || null,
        delta: Math.round(Number(h.delta) || 0),
        ratingAfter: Math.round(Number(h.ratingAfter) || 0),
        mode: h.mode || 'play'
      };
    });
    var calibration = p.calibration || { done: false, step: 0, total: CALIBRATION_SIZE };
    return {
      version: VERSION,
      rating: Math.round(Number(p.rating) || 0),
      skill: Math.round(Number(p.skill) || SKILL_START),
      calibration: {
        done: !!calibration.done,
        step: nonNegativeInt(calibration.step),
        total: Math.max(1, nonNegativeInt(calibration.total) || CALIBRATION_SIZE)
      },
      answerStreak: nonNegativeInt(p.answerStreak),
      bestAnswerStreak: Math.max(nonNegativeInt(p.answerStreak), nonNegativeInt(p.bestAnswerStreak)),
      attempts: nonNegativeInt(p.attempts),
      correct: nonNegativeInt(p.correct),
      mistakes: nonNegativeInt(p.mistakes),
      solved: nonNegativeInt(p.solved),
      themes: themes,
      history: history,
      seen: Object.assign({}, p.seen),
      solvedIds: Object.assign({}, p.solvedIds),
      achievements: Object.assign({}, p.achievements),
      settings: Object.assign({}, defaults().settings, p.settings)
    };
  }

  function normalizeSettings(raw) {
    var out = defaults().settings;
    if (raw && typeof raw === 'object') {
      SETTING_KEYS.forEach(function (key) {
        if (typeof raw[key] === 'boolean') out[key] = raw[key];
      });
    }
    return out;
  }

  function normalizeAchievements(raw) {
    var out = {};
    if (raw && typeof raw === 'object') {
      Object.keys(raw).forEach(function (id) {
        var count = nonNegativeInt(raw[id]);
        if (count > 0 && /^[a-z0-9_-]+$/i.test(id)) out[id] = count;
      });
    }
    return out;
  }

  function normalizeThemes(raw) {
    var out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).forEach(function (theme) {
      var t = raw[theme];
      if (!t || typeof t !== 'object') return;
      var attempts = nonNegativeInt(t.attempts);
      if (!attempts) return;
      var correct = Math.min(attempts, nonNegativeInt(t.correct));
      var mistakes = Math.min(attempts, nonNegativeInt(t.mistakes));
      out[theme] = { attempts: attempts, correct: correct, mistakes: mistakes };
    });
    return out;
  }

  function normalizeHistory(raw) {
    if (!Array.isArray(raw)) return [];
    var out = [];
    raw.forEach(function (h) {
      if (!h || typeof h !== 'object' || !h.id) return;
      out.push({
        id: String(h.id),
        rating: Math.max(0, Math.round(Number(h.rating) || 0)),
        themes: Array.isArray(h.themes) ? h.themes.map(String).slice(0, 12) : [],
        correct: !!h.correct,
        chosen: h.chosen ? String(h.chosen) : null,
        delta: Math.round(Number(h.delta) || 0),
        ratingAfter: Math.max(0, Math.round(Number(h.ratingAfter) || 0)),
        mode: h.mode === 'training' ? 'training' : 'play'
      });
    });
    return out.slice(-HISTORY_LIMIT);
  }

  function normalizeMap(raw) {
    var out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.keys(raw).forEach(function (id) {
      if (raw[id]) out[id] = 1;
    });
    return out;
  }

  /** Приводит любое сохранение к схеме v4. */
  function normalize(raw) {
    var base = defaults();
    if (!raw || typeof raw !== 'object') return base;

    base.settings = normalizeSettings(raw.settings);
    base.achievements = normalizeAchievements(raw.achievements);

    // Старые версии (v1–v3): сохраняем настройки, достижения и лучшую серию,
    // но игровой прогресс стартует заново под новую механику.
    if (raw.version !== VERSION || !raw.calibration || typeof raw.calibration !== 'object') {
      base.bestAnswerStreak = nonNegativeInt(raw.bestAnswerStreak);
      return base;
    }

    base.rating = Math.max(0, Math.min(3000, Math.round(Number(raw.rating) || 0)));
    base.skill = Math.round(clamp(Number(raw.skill), 250, 2900) || SKILL_START);
    base.calibration = {
      done: !!raw.calibration.done,
      step: Math.min(base.calibration.total, nonNegativeInt(raw.calibration.step)),
      total: Math.max(1, nonNegativeInt(raw.calibration.total) || CALIBRATION_SIZE)
    };
    base.answerStreak = nonNegativeInt(raw.answerStreak);
    base.bestAnswerStreak = Math.max(base.answerStreak, nonNegativeInt(raw.bestAnswerStreak));
    base.attempts = nonNegativeInt(raw.attempts);
    base.correct = Math.min(base.attempts, nonNegativeInt(raw.correct));
    base.mistakes = Math.min(base.attempts, nonNegativeInt(raw.mistakes));
    base.solved = nonNegativeInt(raw.solved);
    base.themes = normalizeThemes(raw.themes);
    base.history = normalizeHistory(raw.history);
    base.seen = normalizeMap(raw.seen);
    base.solvedIds = normalizeMap(raw.solvedIds);
    return base;
  }

  function setSetting(progress, key, value) {
    if (SETTING_KEYS.indexOf(key) === -1) return progress;
    var next = clone(progress);
    next.settings[key] = !!value;
    return next;
  }

  /** Сбрасывает игровой прогресс, сохраняя настройки. */
  function reset(progress) {
    var next = defaults();
    next.settings = normalizeSettings(progress && progress.settings);
    return next;
  }

  /** Отмечает полученное достижение (счётчик получений). */
  function recordMilestone(progress, id) {
    if (typeof id !== 'string' || !id) return progress;
    var next = clone(progress);
    next.achievements[id] = (next.achievements[id] || 0) + 1;
    return next;
  }

  /** Точность решений 0..1. */
  function accuracyFraction(progress) {
    var p = progress || defaults();
    return p.attempts > 0 ? Math.max(0, Math.min(1, p.correct / p.attempts)) : 0;
  }

  /** Точность в процентах (целое). */
  function accuracy(progress) {
    return Math.round(accuracyFraction(progress) * 100);
  }

  function themeAccuracy(stats) {
    if (!stats || !stats.attempts) return 0;
    return Math.round((stats.correct / stats.attempts) * 100);
  }

  return {
    VERSION: VERSION,
    CALIBRATION_SIZE: CALIBRATION_SIZE,
    HISTORY_LIMIT: HISTORY_LIMIT,
    SETTING_KEYS: SETTING_KEYS,
    RATING_START: RATING_START,
    SKILL_START: SKILL_START,
    defaults: defaults,
    clone: clone,
    normalize: normalize,
    setSetting: setSetting,
    reset: reset,
    recordMilestone: recordMilestone,
    accuracyFraction: accuracyFraction,
    accuracy: accuracy,
    themeAccuracy: themeAccuracy
  };
});
