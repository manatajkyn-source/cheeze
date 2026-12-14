/*
 * cheeze. core / точка входа
 *
 * Для нативной оболочки, Node или тестов:
 *   const { rules, progress, themes, rating, gameSession, puzzles, adaptive, selector, achievements }
 *     = require('./js/core');
 *
 * В браузере этот файл не обязателен: каждый модуль сам кладёт себя
 * в window.CheezeCore, а index.html подключает их по порядку.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./rules'),
      require('./progress'),
      require('./achievements'),
      require('./themes'),
      require('./rating-system'),
      require('./game-session'),
      require('./puzzle-repository'),
      require('./adaptive-engine'),
      require('./puzzle-selector')
    );
  } else {
    root.CheezeCore = root.CheezeCore || {};
    var c = root.CheezeCore;
    var core = factory(
      c.rules, c.progress, c.achievements, c.themes, c.rating,
      c.gameSession, c.puzzles, c.adaptive, c.selector
    );
    Object.keys(core).forEach(function (key) { c[key] = core[key]; });
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (
  rules, progress, achievements, themes, rating, gameSession, puzzles, adaptive, selector
) {
  'use strict';
  return {
    rules: rules,
    progress: progress,
    achievements: achievements,
    themes: themes,
    rating: rating,
    gameSession: gameSession,
    puzzles: puzzles,
    adaptive: adaptive,
    selector: selector
  };
});
