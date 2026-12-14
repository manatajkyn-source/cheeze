/*
 * cheeze. core / achievements
 * Расширяемый каталог наград за серии верных ответов.
 * Чистые данные и функции: ни DOM, ни звука, ни localStorage.
 *
 * Чтобы добавить новый рубеж, достаточно дописать объект в MILESTONES:
 *   id      — уникальный ключ (используется в профиле и счётчиках);
 *   at      — серия верных ответов, на которой срабатывает награда;
 *   every   — необязательно: повторять награду каждые N ответов после at;
 *   effect  — визуальный эффект для ui/rewards ('flash' | 'particles' | 'knight' | 'festival');
 *   sound   — имя звука для ui/sound ('spark' | 'flow' | 'knight' | 'crown');
 *   haptic  — паттерн вибрации для navigator.vibrate или null;
 *   title   — короткое название награды;
 *   note    — подпись для крупных эффектов.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CheezeCore = root.CheezeCore || {};
    root.CheezeCore.achievements = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MILESTONES = [
    {
      id: 'spark',
      at: 3,
      effect: 'flash',
      sound: 'spark',
      haptic: null,
      title: 'Первая искра',
      note: 'Три верных ответа подряд'
    },
    {
      id: 'flow',
      at: 5,
      effect: 'particles',
      sound: 'flow',
      haptic: [12, 26, 16],
      title: 'Поток',
      note: 'Пять верных ответов подряд'
    },
    {
      id: 'knight',
      at: 10,
      effect: 'knight',
      sound: 'knight',
      haptic: [14, 26, 14, 26, 30],
      title: 'Ход конём',
      note: 'Десять верных ответов подряд'
    },
    {
      id: 'crown',
      at: 20,
      every: 20,
      effect: 'festival',
      sound: 'crown',
      haptic: [16, 30, 16, 30, 16, 30, 40],
      title: 'Королевская серия',
      note: 'Безупречная серия без единого промаха'
    }
  ];

  /**
   * Какие награды срабатывают ровно на этой длине серии.
   * @param {number} streak текущая серия верных ответов подряд
   * @returns {Array<object>} определения наград в порядке каталога
   */
  function forStreak(streak) {
    var n = Math.floor(Number(streak) || 0);
    if (n <= 0) return [];
    return MILESTONES.filter(function (item) {
      if (n === item.at) return true;
      return !!item.every && n > item.at && n % item.every === 0;
    });
  }

  function byId(id) {
    for (var i = 0; i < MILESTONES.length; i++) {
      if (MILESTONES[i].id === id) return MILESTONES[i];
    }
    return null;
  }

  /** Ближайший следующий рубеж после текущей серии (для подсказок в интерфейсе). */
  function nextAfter(streak) {
    var n = Math.floor(Number(streak) || 0);
    for (var i = 0; i < MILESTONES.length; i++) {
      var item = MILESTONES[i];
      if (item.at > n) return item;
      if (item.every) {
        var next = (Math.floor(n / item.every) + 1) * item.every;
        if (next > n) return { id: item.id, at: next, effect: item.effect, title: item.title };
      }
    }
    return null;
  }

  return {
    MILESTONES: MILESTONES,
    forStreak: forStreak,
    byId: byId,
    nextAfter: nextAfter
  };
});
