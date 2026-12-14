/*
 * cheeze. core / adaptive-engine (AdaptiveEngine)
 * Обновляет прогресс после ответа: рейтинг, скрытую оценку силы, калибровку,
 * статистику, темы и историю. Чистые функции: (progress, puzzle, correct) → новый progress.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./rating-system'), require('./progress'), require('./themes'));
  } else {
    root.CheezeCore = root.CheezeCore || {};
    root.CheezeCore.adaptive = factory(root.CheezeCore.rating, root.CheezeCore.progress, root.CheezeCore.themes);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Rating, Progress, Themes) {
  'use strict';

  var UNSEEN_WEAKNESS = 0.35 / 1.5; // нейтральный вес темы, которую игрок ещё не встречал
  var WEAKNESS_SCALE = 0.7;         // вес 0.7 и выше считается максимально слабой темой
  var POST_CALIBRATION_OFFSET = 180; // после калибровки задачи чуть сложнее рейтинга игрока
  var WINDOW_NORMAL = 210;
  var WINDOW_CALIBRATION = 260;

  function isCalibrating(progress) {
    return !(progress && progress.calibration && progress.calibration.done);
  }

  function calibrationInfo(progress) {
    var cal = (progress && progress.calibration) || { done: false, step: 0, total: Rating.CALIBRATION_SIZE };
    var total = Math.max(1, Number(cal.total) || Rating.CALIBRATION_SIZE);
    var step = Math.max(0, Math.min(total, Number(cal.step) || 0));
    return {
      calibrating: !cal.done,
      done: !!cal.done,
      step: step,
      total: total,
      remaining: cal.done ? 0 : Math.max(0, total - step)
    };
  }

  /** Вес слабости темы 0..1: больше ошибок — выше вес; неизученные темы нейтральны. */
  function themeWeight(stats) {
    if (!stats || !stats.attempts) return UNSEEN_WEAKNESS;
    var w = (stats.mistakes + 0.35) / (stats.attempts + 1.5);
    return Math.max(0, Math.min(1, w));
  }

  /** Карта { тема: вес слабости } по текущему прогрессу. */
  function themeWeights(progress) {
    var out = {};
    var themes = (progress && progress.themes) || {};
    Object.keys(themes).forEach(function (theme) {
      out[theme] = themeWeight(themes[theme]);
    });
    return out;
  }

  function themeRows(progress) {
    var themes = (progress && progress.themes) || {};
    var rows = [];
    Object.keys(themes).forEach(function (theme) {
      var s = themes[theme];
      if (!s || !s.attempts) return;
      rows.push({
        theme: theme,
        label: Themes.labelOf(theme),
        attempts: s.attempts,
        correct: s.correct,
        mistakes: s.mistakes,
        accuracy: Math.round((s.correct / s.attempts) * 100),
        weakness: themeWeight(s)
      });
    });
    return rows;
  }

  /** Самые слабые темы (для профиля и подбора). */
  function weakThemes(progress, limit) {
    return themeRows(progress)
      .filter(function (r) { return r.mistakes > 0; })
      .sort(function (a, b) {
        return (b.weakness - a.weakness) || (b.mistakes - a.mistakes) || (b.attempts - a.attempts);
      })
      .slice(0, limit || 3);
  }

  /** Самые сильные темы: минимум 2 попытки, высокая точность. */
  function strongThemes(progress, limit) {
    return themeRows(progress)
      .filter(function (r) { return r.attempts >= 2 && r.correct > 0; })
      .sort(function (a, b) {
        return (b.accuracy - a.accuracy) || (b.correct - a.correct) || (b.attempts - a.attempts);
      })
      .slice(0, limit || 3);
  }

  /** Темы последних решений (сначала самые свежие) — для штрафа за повторы. */
  function recentThemes(progress, count) {
    var n = count || 8;
    var history = (progress && progress.history) || [];
    var out = [];
    for (var i = history.length - 1; i >= 0 && out.length < n; i--) {
      var list = Themes.prioritySkillThemes(history[i].themes || []);
      for (var j = 0; j < list.length; j++) out.push(list[j]);
    }
    return out;
  }

  /**
   * Диапазон рейтинга задач для подбора.
   * В калибровке сложность идёт за скрытой оценкой силы (стартует с умеренных ~900),
   * после калибровки — за рейтингом игрока с небольшим превышением:
   * так задача остаётся чуть сложнее текущего уровня, а ошибки заметно снижают рейтинг.
   */
  function targetRange(progress, opts) {
    opts = opts || {};
    var p = progress || Progress.defaults();
    var cal = isCalibrating(p);
    var windowSize = opts.window || (cal ? WINDOW_CALIBRATION : WINDOW_NORMAL);
    var target;
    if (cal) {
      target = Rating.clampSkill(p.skill);
    } else {
      target = Math.max(400, Math.min(2800, Rating.clampRating(p.rating) + POST_CALIBRATION_OFFSET));
    }
    var min = Math.max(300, Math.round(target - windowSize));
    var max = Math.min(3000, Math.round(target + windowSize));
    return { target: target, window: windowSize, min: min, max: max, calibrating: cal };
  }

  /**
   * Учитывает ответ на задачу.
   * @param {object} progress текущий прогресс (не мутируется)
   * @param {object} puzzle задача { id, rating, themes }
   * @param {boolean} correct верно ли решено
   * @param {{rated?:boolean, chosen?:string, mode?:string}} opts
   */
  function applyResult(progress, puzzle, correct, opts) {
    opts = opts || {};
    var rated = opts.rated !== false;
    var mode = opts.mode === 'training' ? 'training' : 'play';
    var prev = Progress.clone(progress);
    var wasCalibrating = isCalibrating(prev);
    var ratingBefore = prev.rating;
    var ratingInfo = { before: ratingBefore, after: ratingBefore, delta: 0, expected: 0, k: 0 };

    if (rated) {
      var updated = Rating.updateRating(prev.rating, puzzle.rating, correct, wasCalibrating);
      ratingInfo = {
        before: ratingBefore,
        after: updated.rating,
        delta: updated.delta,
        expected: updated.expected,
        k: updated.k
      };
      prev.rating = updated.rating;
      // Скрытая оценка силы нужна только для лестницы калибровки.
      if (wasCalibrating) {
        prev.skill = Rating.updateSkill(prev.skill, puzzle.rating, correct, wasCalibrating);
      }
    }

    var justFinishedCalibration = false;
    if (rated && wasCalibrating) {
      prev.calibration.step = Math.min(prev.calibration.total, prev.calibration.step + 1);
      if (prev.calibration.step >= prev.calibration.total) {
        prev.calibration.done = true;
        justFinishedCalibration = true;
      }
    }

    prev.attempts += 1;
    if (correct) {
      prev.correct += 1;
      prev.solved += 1;
      prev.answerStreak += 1;
      if (prev.answerStreak > prev.bestAnswerStreak) prev.bestAnswerStreak = prev.answerStreak;
    } else {
      prev.mistakes += 1;
      prev.answerStreak = 0;
    }

    // Статистика по темам (только осмысленные шахматные темы).
    var skillThemes = [];
    var seenThemes = {};
    (puzzle.themes || []).forEach(function (theme) {
      if (!Themes.isSkillTheme(theme) || seenThemes[theme]) return;
      seenThemes[theme] = true;
      skillThemes.push(theme);
      var st = prev.themes[theme] || { attempts: 0, correct: 0, mistakes: 0 };
      st.attempts += 1;
      if (correct) st.correct += 1; else st.mistakes += 1;
      prev.themes[theme] = st;
    });

    // История (ограниченная), отметки о показанных и решённых задачах.
    prev.history.push({
      id: String(puzzle.id),
      rating: Math.round(Number(puzzle.rating) || 0),
      themes: Themes.prioritySkillThemes(puzzle.themes || []).slice(0, 8),
      correct: !!correct,
      chosen: opts.chosen ? String(opts.chosen) : null,
      delta: ratingInfo.delta,
      ratingAfter: prev.rating,
      mode: mode
    });
    if (prev.history.length > Progress.HISTORY_LIMIT) {
      prev.history = prev.history.slice(-Progress.HISTORY_LIMIT);
    }
    prev.seen[String(puzzle.id)] = 1;
    if (correct) prev.solvedIds[String(puzzle.id)] = 1;

    var events = Rating.diff(ratingBefore, prev.rating);
    if (!rated) {
      // В тренировке рейтинг не меняется: обнуляем события колеса.
      events = Rating.diff(ratingBefore, ratingBefore);
    }

    return {
      progress: prev,
      correct: !!correct,
      rated: rated,
      mode: mode,
      puzzle: puzzle,
      rating: ratingInfo,
      ratingEvents: events,
      calibration: {
        wasCalibrating: wasCalibrating,
        justFinished: justFinishedCalibration,
        done: prev.calibration.done,
        step: prev.calibration.step,
        total: prev.calibration.total
      },
      streak: prev.answerStreak,
      bestStreak: prev.bestAnswerStreak,
      themes: skillThemes
    };
  }

  return {
    UNSEEN_WEAKNESS: UNSEEN_WEAKNESS,
    WEAKNESS_SCALE: WEAKNESS_SCALE,
    POST_CALIBRATION_OFFSET: POST_CALIBRATION_OFFSET,
    WINDOW_NORMAL: WINDOW_NORMAL,
    WINDOW_CALIBRATION: WINDOW_CALIBRATION,
    isCalibrating: isCalibrating,
    calibrationInfo: calibrationInfo,
    themeWeight: themeWeight,
    themeWeights: themeWeights,
    themeRows: themeRows,
    weakThemes: weakThemes,
    strongThemes: strongThemes,
    recentThemes: recentThemes,
    targetRange: targetRange,
    applyResult: applyResult
  };
});
