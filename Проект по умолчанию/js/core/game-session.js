/*
 * cheeze. core / game-session
 * Многоходовая сессия задачи Lichess.
 *
 * Формат Lichess: FEN — позиция ДО хода соперника, цвет в FEN — соперник.
 * Moves[0] — ход соперника (применяется автоматически),
 * Moves[1], Moves[3], … — ходы решающего, Moves[2], Moves[4], … — ответы соперника.
 * Последний ход линии всегда за решающим (длина Moves чётная).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./rules'));
  } else {
    root.CheezeCore = root.CheezeCore || {};
    root.CheezeCore.gameSession = factory(root.CheezeCore.rules);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (rules) {
  'use strict';

  var UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

  function otherColor(c) { return c === 'w' ? 'b' : 'w'; }

  function parseUci(uci) {
    var s = String(uci || '').trim().toLowerCase();
    if (!UCI_RE.test(s)) return null;
    return {
      uci: s,
      from: s.slice(0, 2),
      to: s.slice(2, 4),
      promo: s.length > 4 ? s[4].toUpperCase() : null
    };
  }

  /** Ход из legalMoves → UCI-строка (e2e4, e7e8q, e1g1 для рокировки). */
  function moveToUci(size, move) {
    if (!move) return '';
    return rules.nameOf(size, move.from) + rules.nameOf(size, move.to) +
      (move.promo ? String(move.promo).toLowerCase() : '');
  }

  /** Ищет легальный ход по UCI в текущей позиции. */
  function findMoveByUci(state, uci, legal) {
    var parsed = parseUci(uci);
    if (!parsed) return null;
    var size = state.size;
    var from = rules.squareOf(size, parsed.from);
    var to = rules.squareOf(size, parsed.to);
    if (from < 0 || to < 0) return null;
    var list = legal || rules.legalMoves(state);
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (m.from !== from || m.to !== to) continue;
      if (m.promo) {
        if (m.promo === parsed.promo) return m;
      } else if (!parsed.promo) {
        return m;
      }
    }
    return null;
  }

  function normalizeMoves(moves) {
    if (Array.isArray(moves)) {
      return moves.map(function (m) { return String(m || '').trim().toLowerCase(); }).filter(Boolean);
    }
    return String(moves || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  }

  /** Нотация линии с номерами ходов: «24… Bg3 25. Re7+ …». */
  function formatLine(steps) {
    var parts = [];
    var lastWasWhite = false;
    for (var i = 0; i < steps.length; i++) {
      var s = steps[i];
      if (s.color === 'w') {
        parts.push(s.moveNumber + '. ' + s.san);
        lastWasWhite = true;
      } else if (lastWasWhite) {
        parts[parts.length - 1] += ' ' + s.san;
        lastWasWhite = false;
      } else {
        parts.push((parts.length ? '' : s.moveNumber + '… ') + s.san);
      }
    }
    return parts.join(' ');
  }

  /**
   * Проверяет FEN и всю линию ходов (легальность каждого хода).
   * @returns {{ok:boolean, error?:string, steps?:Array}}
   */
  function buildSteps(fen, moves) {
    var list = normalizeMoves(moves);
    if (list.length < 2) return { ok: false, error: 'too few moves' };
    var state;
    try {
      state = rules.parseFen(fen);
    } catch (err) {
      return { ok: false, error: 'bad fen' };
    }
    if (state.size !== 8) return { ok: false, error: 'not 8x8' };
    var steps = [];
    for (var i = 0; i < list.length; i++) {
      if (!UCI_RE.test(list[i])) return { ok: false, error: 'bad uci ' + list[i] };
      var legal = rules.legalMoves(state);
      var move = findMoveByUci(state, list[i], legal);
      if (!move) return { ok: false, error: 'illegal move ' + list[i] };
      var san = rules.sanOf(state, move, legal);
      var next = rules.applyMove(state, move);
      steps.push({
        index: i,
        uci: list[i],
        san: san,
        from: move.from,
        to: move.to,
        promo: move.promo || null,
        captured: move.captured || null,
        color: state.turn,
        moveNumber: state.fullmove,
        stateBefore: state,
        stateAfter: next
      });
      state = next;
    }
    return { ok: true, steps: steps, finalState: state };
  }

  /**
   * Создаёт сессию задачи.
   * @param {{id:string, fen:string, moves:string[]|string}} puzzle
   * @returns {object|null} null, если позиция или линия некорректны
   */
  function createSession(puzzle) {
    if (!puzzle || !puzzle.fen || !puzzle.moves) return null;
    var built = buildSteps(puzzle.fen, puzzle.moves);
    if (!built.ok) return null;

    var steps = built.steps;
    var startState = steps[0].stateBefore;
    var solverColor = otherColor(startState.turn);

    var session = {
      puzzle: puzzle,
      startState: startState,
      solverColor: solverColor,
      orientation: solverColor,
      steps: steps,
      setup: steps[0],
      line: steps,
      finalState: built.finalState,
      state: steps[0].stateAfter,
      index: 1,
      status: 'playing', // 'playing' | 'solved'
      lastMove: { from: steps[0].from, to: steps[0].to },
      setupMove: { from: steps[0].from, to: steps[0].to },

      pendingReply: null,

      solutionLine: function () { return formatLine(steps); },
      remainingLine: function () { return formatLine(steps.slice(this.index)); },

      expected: function () {
        if (this.status !== 'playing' || this.pendingReply) return null;
        return this.index < steps.length ? steps[this.index] : null;
      },

      legalMoves: function () {
        return rules.legalMoves(this.state);
      },

      movesFrom: function (square) {
        return rules.legalMoves(this.state).filter(function (m) { return m.from === square; });
      },

      /** SAN-описание хода в текущей позиции (для сообщения об ошибке). */
      describeMove: function (move) {
        var legal = rules.legalMoves(this.state);
        var found = null;
        for (var i = 0; i < legal.length; i++) {
          var m = legal[i];
          if (m.from === move.from && m.to === move.to && (m.promo || null) === (move.promo || null)) {
            found = m;
            break;
          }
        }
        return found ? rules.sanOf(this.state, found, legal) : '';
      },

      isSolved: function () { return this.status === 'solved'; },

      /**
       * Попытка хода игрока. При верном ходе применяет только ход игрока;
       * ответ соперника добавляется отдельно методом applyReply() —
       * так интерфейс успевает показать ход игрока и паузу перед ответом.
       * @returns {object} результат попытки
       */
      attempt: function (move) {
        if (this.status !== 'playing' || this.pendingReply) {
          return { correct: false, finished: true, state: this.state };
        }
        var exp = steps[this.index];
        var same = move && move.from === exp.from && move.to === exp.to &&
          (move.promo || null) === (exp.promo || null);
        if (!same) {
          return {
            correct: false,
            finished: false,
            state: this.state,
            expected: exp,
            attempted: move ? { from: move.from, to: move.to, promo: move.promo || null, san: this.describeMove(move) } : null
          };
        }

        var legal = rules.legalMoves(this.state);
        var applied = findMoveByUci(this.state, exp.uci, legal) || move;
        var san = rules.sanOf(this.state, applied, legal);
        this.state = rules.applyMove(this.state, applied);
        this.lastMove = { from: applied.from, to: applied.to };
        this.index += 1;

        if (this.index >= steps.length) {
          this.status = 'solved';
          return {
            correct: true,
            solved: true,
            finished: true,
            san: san,
            uci: exp.uci,
            move: { from: applied.from, to: applied.to, promo: applied.promo || null, captured: applied.captured || null },
            state: this.state,
            reply: null,
            finalState: this.state
          };
        }

        // Следующий шаг линии — ответ соперника; применим его после паузы.
        var replyStep = steps[this.index];
        this.pendingReply = replyStep;
        return {
          correct: true,
          solved: false,
          finished: false,
          san: san,
          uci: exp.uci,
          move: { from: applied.from, to: applied.to, promo: applied.promo || null, captured: applied.captured || null },
          state: this.state,
          reply: {
            uci: replyStep.uci,
            san: replyStep.san,
            from: replyStep.from,
            to: replyStep.to,
            promo: replyStep.promo || null
          }
        };
      },

      /**
       * Применяет заранее известный ответ соперника (после хода игрока).
       * @returns {object|null} { reply, state, solved, next }
       */
      applyReply: function () {
        if (this.status !== 'playing' || !this.pendingReply) return null;
        var replyStep = this.pendingReply;
        this.pendingReply = null;
        var legal = rules.legalMoves(this.state);
        var replyMove = findMoveByUci(this.state, replyStep.uci, legal);
        if (!replyMove) {
          this.status = 'solved';
          return { correct: true, solved: true, reply: null, state: this.state, finalState: this.state };
        }
        this.state = rules.applyMove(this.state, replyMove);
        this.lastMove = { from: replyMove.from, to: replyMove.to };
        this.index += 1;
        var reply = {
          uci: replyStep.uci,
          san: replyStep.san,
          from: replyMove.from,
          to: replyMove.to,
          captured: replyMove.captured || null,
          promo: replyMove.promo || null,
          move: replyMove,
          state: this.state,
          lastMove: this.lastMove
        };
        if (this.index >= steps.length) {
          this.status = 'solved';
          return { correct: true, solved: true, reply: reply, state: this.state, finalState: this.state };
        }
        return { correct: true, solved: false, reply: reply, state: this.state, next: steps[this.index] };
      }
    };

    return session;
  }

  /** Быстрая проверка задачи: FEN 8×8 и вся линия легальна. */
  function validatePuzzle(puzzle) {
    if (!puzzle || !puzzle.fen || !puzzle.moves) return false;
    return buildSteps(puzzle.fen, puzzle.moves).ok;
  }

  return {
    UCI_RE: UCI_RE,
    parseUci: parseUci,
    moveToUci: moveToUci,
    findMoveByUci: findMoveByUci,
    normalizeMoves: normalizeMoves,
    formatLine: formatLine,
    buildSteps: buildSteps,
    createSession: createSession,
    validatePuzzle: validatePuzzle
  };
});
