/*
 * cheeze. core / themes
 * Справочник шахматных тем Lichess: русские названия, категории тренировки
 * и короткие пояснения для разбора ошибок. Чистые данные и функции.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CheezeCore = root.CheezeCore || {};
    root.CheezeCore.themes = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var THEMES = {
    /* Мат */
    mateIn1: { ru: 'Мат в 1 ход', group: 'mate', explain: 'Мат ставится одним точным ходом.' },
    mateIn2: { ru: 'Мат в 2 хода', group: 'mate', explain: 'Мат ставится форсированной комбинацией в два хода.' },
    mateIn3: { ru: 'Мат в 3 хода', group: 'mate', explain: 'Мат достигается точным расчётом на три хода.' },
    mateIn4: { ru: 'Мат в 4 хода', group: 'mate', explain: 'Мат достигается точным расчётом на четыре хода.' },
    mateIn5: { ru: 'Мат в 5 ходов', group: 'mate', explain: 'Мат достигается точным расчётом на пять ходов.' },
    mate: { ru: 'Мат', group: 'mate', explain: 'Цель — поставить мат королю соперника.' },
    backRankMate: { ru: 'Мат по последней горизонтали', group: 'mate', explain: 'Король заперт собственными фигурами на последней горизонтали.' },
    smotheredMate: { ru: 'Спёртый мат', group: 'mate', explain: 'Конь ставит мат королю, запертому своими же фигурами.' },
    doubleBishopMate: { ru: 'Мат двумя слонами', group: 'mate', explain: 'Два слона отсекают королю все поля.' },
    arabianMate: { ru: 'Арабский мат', group: 'mate', explain: 'Ладья и конь согласованно атакуют короля.' },
    anastasiaMate: { ru: 'Мат Анастасии', group: 'mate', explain: 'Конь и ладья взаимодействуют у края доски.' },
    hookMate: { ru: 'Мат крюком', group: 'mate', explain: 'Ладья, конь и пешка запирают короля.' },
    epauletteMate: { ru: 'Мат с эполетами', group: 'mate', explain: 'Ферзь ставит мат королю, зажатому своими фигурами.' },

    /* Тактика */
    fork: { ru: 'Вилка', group: 'tactics', explain: 'Одна фигура одновременно нападает на две цели.' },
    pin: { ru: 'Связка', group: 'tactics', explain: 'Фигура не может уйти, потому что прикрывает более ценную.' },
    skewer: { ru: 'Сквозной удар', group: 'tactics', explain: 'Ценная фигура уходит с линии, открывая удар по стоящей за ней.' },
    discoveredAttack: { ru: 'Вскрытое нападение', group: 'tactics', explain: 'Уходящая фигура открывает линию для другой.' },
    doubleCheck: { ru: 'Двойной шах', group: 'tactics', explain: 'Шах дают сразу две фигуры — король обязан отступить.' },
    sacrifice: { ru: 'Жертва', group: 'tactics', explain: 'Материал отдаётся ради решающего продолжения.' },
    hangingPiece: { ru: 'Висящая фигура', group: 'tactics', explain: 'Незащищённую фигуру соперника можно забрать.' },
    trappedPiece: { ru: 'Пойманная фигура', group: 'tactics', explain: 'У фигуры соперника нет безопасных полей отхода.' },
    deflection: { ru: 'Отвлечение', group: 'tactics', explain: 'Защитник отвлекается от своей главной задачи.' },
    attraction: { ru: 'Завлечение', group: 'tactics', explain: 'Король или фигура соперника заманивается на нужное поле.' },
    clearance: { ru: 'Освобождение линии', group: 'tactics', explain: 'Своя фигура уходит, освобождая дорогу другой.' },
    interference: { ru: 'Перекрытие', group: 'tactics', explain: 'Фигура встаёт на линию, разрывая взаимодействие соперника.' },
    intermezzo: { ru: 'Промежуточный ход', group: 'tactics', explain: 'Вместо ожидаемого ответа следует более сильный ход.' },
    quietMove: { ru: 'Тихий ход', group: 'tactics', explain: 'Нешахующий и не берущий ход создаёт решающую угрозу.' },
    xRayAttack: { ru: 'Рентген', group: 'tactics', explain: 'Фигура атакует сквозь другую фигуру.' },
    zugzwang: { ru: 'Цугцванг', group: 'tactics', explain: 'Любой ход соперника ухудшает его позицию.' },
    enPassant: { ru: 'Взятие на проходе', group: 'tactics', explain: 'Пешка может взять только что сделавшую двойной ход.' },
    castling: { ru: 'Рокировка', group: 'tactics', explain: 'Король и ладья одновременно меняют позицию.' },
    defensiveMove: { ru: 'Защитный ход', group: 'tactics', explain: 'Ход спасает позицию от угрозы соперника.' },
    promotion: { ru: 'Превращение пешки', group: 'endgame', explain: 'Пешка достигает последней горизонтали и превращается в фигуру.' },
    advancedPawn: { ru: 'Проходная пешка', group: 'endgame', explain: 'Пешка близка к превращению и отвлекает фигуры соперника.' },
    underPromotion: { ru: 'Превращение в лёгкую фигуру', group: 'endgame', explain: 'Иногда конь или слон при превращении сильнее ферзя.' },

    /* Фазы */
    opening: { ru: 'Дебют', group: 'phase', explain: 'Решение подсказывает логика дебютной борьбы за центр и развитие.' },
    middlegame: { ru: 'Миттельшпиль', group: 'phase', explain: 'Ключ к позиции — согласованная игра фигур в центре и у короля.' },
    endgame: { ru: 'Эндшпиль', group: 'endgame', explain: 'В эндшпиле решают активность фигур и точный расчёт.' },
    rookEndgame: { ru: 'Ладейный эндшпиль', group: 'endgame', explain: 'В ладейном эндшпиле важны активность ладьи и отсечение короля.' },
    pawnEndgame: { ru: 'Пешечный эндшпиль', group: 'endgame', explain: 'В пешечном эндшпиле всё решает гонка пешек и оппозиция королей.' },
    queenEndgame: { ru: 'Ферзевый эндшпиль', group: 'endgame', explain: 'Ферзевый эндшпиль требует точного расчёта шахов и вечного преследования.' },
    bishopEndgame: { ru: 'Слоновый эндшпиль', group: 'endgame', explain: 'В слоновом эндшпиле важны цвет комплекса и дальнобойность слона.' },
    knightEndgame: { ru: 'Коневой эндшпиль', group: 'endgame', explain: 'Конь силён в закрытой позиции и слаб в борьбе против пешек на флангах.' },
    fortress: { ru: 'Крепость', group: 'endgame', explain: 'Позиция защищается крепостью — соперник не может прорваться.' }
  };

  /* Категории тренировки: наборы тем. */
  var TACTICS = [
    'fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck', 'sacrifice', 'hangingPiece',
    'trappedPiece', 'deflection', 'attraction', 'clearance', 'interference', 'intermezzo',
    'quietMove', 'xRayAttack', 'enPassant', 'castling', 'defensiveMove', 'zugzwang',
    'promotion', 'advancedPawn', 'underPromotion'
  ];

  var COMBINATION = [
    'sacrifice', 'attraction', 'deflection', 'clearance', 'interference', 'discoveredAttack',
    'doubleCheck', 'quietMove', 'xRayAttack', 'intermezzo', 'zugzwang'
  ];

  var CATEGORIES = [
    { id: 'all', title: 'Все темы', note: 'Смешанная серия задач' },
    { id: 'tactics', title: 'Тактика', note: 'Вилки, связки, жертвы и другие приёмы' },
    { id: 'mate', title: 'Мат', note: 'Мат в 1–5 ходов и матовые конструкции' },
    { id: 'endgame', title: 'Эндшпиль', note: 'Пешечные, ладейные и другие окончания' },
    { id: 'combination', title: 'Комбинации', note: 'Расчётные многоходовые идеи' }
  ];

  function labelOf(theme) {
    if (THEMES[theme] && THEMES[theme].ru) return THEMES[theme].ru;
    // Неизвестная тема Lichess: аккуратно разбиваем camelCase.
    return String(theme || '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, function (c) { return c.toUpperCase(); });
  }

  function isMateTheme(theme) {
    return /^mate/i.test(theme) || /Mate$/.test(theme);
  }

  function isEndgameTheme(theme) {
    return /endgame/i.test(theme) || theme === 'promotion' || theme === 'advancedPawn' ||
      theme === 'underPromotion' || theme === 'fortress';
  }

  function matchesCategory(theme, category) {
    if (!category || category === 'all') return true;
    if (category === 'mate') return isMateTheme(theme);
    if (category === 'endgame') return isEndgameTheme(theme);
    if (category === 'tactics') return TACTICS.indexOf(theme) !== -1;
    if (category === 'combination') return COMBINATION.indexOf(theme) !== -1;
    return false;
  }

  /** Подходит ли задача под категорию тренировки. */
  function puzzleMatchesCategory(themes, category) {
    if (!category || category === 'all') return true;
    var list = themes || [];
    for (var i = 0; i < list.length; i++) {
      if (matchesCategory(list[i], category)) return true;
    }
    return false;
  }

  /** Темы, по которым имеет смысл считать статистику силы игрока. */
  function isSkillTheme(theme) {
    var info = THEMES[theme];
    return !!(info && info.group);
  }

  function skillThemes(themes) {
    return (themes || []).filter(isSkillTheme);
  }

  /** Приоритетные темы для статистики: сначала мотивы/мат/эндшпиль, потом фазы. */
  function prioritySkillThemes(themes) {
    var list = skillThemes(themes).slice();
    var rank = { tactics: 0, mate: 0, endgame: 1, phase: 2 };
    list.sort(function (a, b) {
      return (rank[THEMES[a].group] || 9) - (rank[THEMES[b].group] || 9);
    });
    return list;
  }

  function expertise(theme) {
    var info = THEMES[theme];
    return info && typeof info.explain === 'string' ? info.explain : '';
  }

  /**
   * Короткое пояснение к задаче по её темам.
   * @returns {{labels: string[], text: string, primary: string[]}}
   */
  function describe(themes) {
    var list = prioritySkillThemes(themes);
    var seen = {};
    var labels = [];
    var texts = [];
    for (var i = 0; i < list.length && labels.length < 3; i++) {
      var t = list[i];
      if (seen[t]) continue;
      seen[t] = true;
      labels.push(labelOf(t));
      var e = expertise(t);
      if (e && texts.length < 2 && texts.indexOf(e) === -1) texts.push(e);
    }
    return {
      primary: list.slice(0, 4),
      labels: labels,
      text: texts.join(' ')
    };
  }

  function categoryById(id) {
    for (var i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i].id === id) return CATEGORIES[i];
    return CATEGORIES[0];
  }

  /** Список тем Lichess для категории тренировки (для фильтра репозитория). */
  function categoryThemes(category) {
    if (!category || category === 'all') return [];
    if (category === 'tactics') return TACTICS.slice();
    if (category === 'combination') return COMBINATION.slice();
    var out = Object.keys(THEMES).filter(function (theme) {
      return category === 'mate' ? isMateTheme(theme) : isEndgameTheme(theme);
    });
    return out;
  }

  return {
    THEMES: THEMES,
    CATEGORIES: CATEGORIES,
    TACTICS: TACTICS,
    COMBINATION: COMBINATION,
    categoryThemes: categoryThemes,
    labelOf: labelOf,
    isMateTheme: isMateTheme,
    isEndgameTheme: isEndgameTheme,
    matchesCategory: matchesCategory,
    puzzleMatchesCategory: puzzleMatchesCategory,
    isSkillTheme: isSkillTheme,
    skillThemes: skillThemes,
    prioritySkillThemes: prioritySkillThemes,
    describe: describe,
    categoryById: categoryById
  };
});
