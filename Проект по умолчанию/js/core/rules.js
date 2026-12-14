/*
 * cheeze. core / rules
 * Чистая шахматная логика. Никакого DOM, window или localStorage.
 *
 * Поддерживаются доски 4x4, 6x6 и 8x8 (размер выводится из FEN).
 * Модуль можно подключить как <script> (window.CheezeCore.rules)
 * или через require()/import в нативном приложении.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CheezeCore = root.CheezeCore || {};
    root.CheezeCore.rules = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  var KNIGHT_D = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  var KING_D = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  var ROOK_D = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  var BISHOP_D = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  var FILES = 'abcdefgh';

  function isWhitePiece(p) { return p === p.toUpperCase(); }
  function colorOf(p) { return p === p.toUpperCase() ? 'w' : 'b'; }
  function other(color) { return color === 'w' ? 'b' : 'w'; }
  function rankOf(size, sq) { return Math.floor(sq / size); }
  function fileOf(size, sq) { return sq % size; }
  function inBoard(size, r, c) { return r >= 0 && r < size && c >= 0 && c < size; }
  function nameOf(size, sq) { return FILES[fileOf(size, sq)] + (size - rankOf(size, sq)); }

  /** 'e4' -> индекс клетки на доске заданного размера. */
  function squareOf(size, name) {
    if (typeof name !== 'string' || name.length < 2) return -1;
    var file = FILES.indexOf(name[0].toLowerCase());
    var rank = Number(name.slice(1));
    if (file < 0 || file >= size || rank < 1 || rank > size) return -1;
    return (size - rank) * size + file;
  }

  function parseFen(fen) {
    var parts = String(fen).trim().split(/\s+/);
    var rows = parts[0].split('/');
    var size = rows.length;

    if (size < 2 || size > 8) {
      throw new Error('cheeze: поддерживаются доски от 2x2 до 8x8, получено ' + size);
    }

    var board = new Array(size * size);
    for (var i = 0; i < board.length; i++) board[i] = null;

    for (var r = 0; r < size; r++) {
      var c = 0;
      var row = rows[r] || String(size);
      for (var k = 0; k < row.length; k++) {
        var ch = row[k];
        if (ch >= '1' && ch <= '9') {
          c += Number(ch);
        } else if (inBoard(size, r, c)) {
          board[r * size + c] = ch;
          c++;
        }
      }
    }

    var ep = -1;
    var epRaw = parts[3];
    if (epRaw && epRaw !== '-') {
      var epFile = FILES.indexOf(epRaw[0]);
      var epRank = Number(epRaw[1]);
      if (epFile >= 0 && epFile < size && epRank >= 1 && epRank <= size) {
        ep = epFile + (size - epRank) * size;
      }
    }

    return {
      size: size,
      board: board,
      turn: parts[1] === 'b' ? 'b' : 'w',
      castling: parts[2] && parts[2] !== '-' ? parts[2] : '',
      ep: ep,
      halfmove: Number(parts[4] || 0),
      fullmove: Number(parts[5] || 1)
    };
  }

  /* ---------- Атаки ---------- */

  function attacked(state, square, byColor) {
    var size = state.size;
    var board = state.board;
    var r = rankOf(size, square);
    var c = fileOf(size, square);
    var isW = byColor === 'w';
    var pawn = isW ? 'P' : 'p';
    var knight = isW ? 'N' : 'n';
    var king = isW ? 'K' : 'k';

    // пешки: белые атакуют вверх, поэтому стоят строкой ниже (r + 1)
    var pr = isW ? r + 1 : r - 1;
    for (var dc = -1; dc <= 1; dc += 2) {
      if (inBoard(size, pr, c + dc) && board[pr * size + (c + dc)] === pawn) return true;
    }

    for (var i = 0; i < KNIGHT_D.length; i++) {
      var nr = r + KNIGHT_D[i][0], nc = c + KNIGHT_D[i][1];
      if (inBoard(size, nr, nc) && board[nr * size + nc] === knight) return true;
    }

    for (var j = 0; j < KING_D.length; j++) {
      var kr = r + KING_D[j][0], kc = c + KING_D[j][1];
      if (inBoard(size, kr, kc) && board[kr * size + kc] === king) return true;
    }

    for (var d1 = 0; d1 < ROOK_D.length; d1++) {
      var rr = r + ROOK_D[d1][0], cc = c + ROOK_D[d1][1];
      while (inBoard(size, rr, cc)) {
        var p1 = board[rr * size + cc];
        if (p1) {
          if (colorOf(p1) === byColor && (p1.toUpperCase() === 'R' || p1.toUpperCase() === 'Q')) return true;
          break;
        }
        rr += ROOK_D[d1][0]; cc += ROOK_D[d1][1];
      }
    }

    for (var d2 = 0; d2 < BISHOP_D.length; d2++) {
      var br = r + BISHOP_D[d2][0], bc = c + BISHOP_D[d2][1];
      while (inBoard(size, br, bc)) {
        var p2 = board[br * size + bc];
        if (p2) {
          if (colorOf(p2) === byColor && (p2.toUpperCase() === 'B' || p2.toUpperCase() === 'Q')) return true;
          break;
        }
        br += BISHOP_D[d2][0]; bc += BISHOP_D[d2][1];
      }
    }

    return false;
  }

  function kingSquare(board, white) {
    var k = white ? 'K' : 'k';
    for (var i = 0; i < board.length; i++) if (board[i] === k) return i;
    return -1;
  }

  function inCheck(state, color) {
    var ks = kingSquare(state.board, color === 'w');
    if (ks === -1) return false;
    return attacked(state, ks, other(color));
  }

  /* ---------- Генерация ходов ---------- */

  function genPseudo(state) {
    var size = state.size;
    var b = state.board;
    var white = state.turn === 'w';
    var moves = [];

    function push(from, to, extra) {
      moves.push({
        from: from,
        to: to,
        piece: b[from],
        captured: extra && extra.ep ? extra.captured : (b[to] || null),
        promo: (extra && extra.promo) || null,
        castle: (extra && extra.castle) || null,
        ep: !!(extra && extra.ep),
        double: !!(extra && extra.double)
      });
    }

    for (var from = 0; from < b.length; from++) {
      var p = b[from];
      if (!p || isWhitePiece(p) !== white) continue;

      var r = rankOf(size, from);
      var c = fileOf(size, from);
      var type = p.toUpperCase();
      var i, rr, cc, to;

      if (type === 'P') {
        var dir = white ? -1 : 1;
        var startRank = white ? size - 2 : 1;
        var promoRank = white ? 0 : size - 1;

        if (inBoard(size, r + dir, c) && !b[(r + dir) * size + c]) {
          to = (r + dir) * size + c;
          if (r + dir === promoRank) {
            push(from, to, { promo: 'Q' }); push(from, to, { promo: 'R' });
            push(from, to, { promo: 'B' }); push(from, to, { promo: 'N' });
          } else {
            push(from, to);
            if (r === startRank && !b[(r + 2 * dir) * size + c]) {
              push(from, (r + 2 * dir) * size + c, { double: true });
            }
          }
        }

        for (var dc = -1; dc <= 1; dc += 2) {
          rr = r + dir; cc = c + dc;
          if (!inBoard(size, rr, cc)) continue;
          to = rr * size + cc;
          if (b[to] && isWhitePiece(b[to]) !== white) {
            if (rr === promoRank) {
              push(from, to, { promo: 'Q' }); push(from, to, { promo: 'R' });
              push(from, to, { promo: 'B' }); push(from, to, { promo: 'N' });
            } else {
              push(from, to);
            }
          } else if (to === state.ep && !b[to]) {
            push(from, to, { ep: true, captured: b[r * size + (c + dc)] });
          }
        }
      } else if (type === 'N' || type === 'K') {
        var deltas = type === 'N' ? KNIGHT_D : KING_D;
        for (i = 0; i < deltas.length; i++) {
          rr = r + deltas[i][0]; cc = c + deltas[i][1];
          if (!inBoard(size, rr, cc)) continue;
          to = rr * size + cc;
          var target = b[to];
          if (target && isWhitePiece(target) === white) continue;
          push(from, to);
        }

        // рокировка — на классической доске 8x8 и на учебной 6x6
        if (type === 'K' && size === 8) {
          var enemy = white ? 'b' : 'w';
          var rights = state.castling;
          if (white) {
            if (rights.indexOf('K') !== -1 && !b[61] && !b[62] && b[63] === 'R' &&
                !attacked(state, 60, enemy) && !attacked(state, 61, enemy) && !attacked(state, 62, enemy)) {
              push(60, 62, { castle: 'K' });
            }
            if (rights.indexOf('Q') !== -1 && !b[59] && !b[58] && !b[57] && b[56] === 'R' &&
                !attacked(state, 60, enemy) && !attacked(state, 59, enemy) && !attacked(state, 58, enemy)) {
              push(60, 58, { castle: 'Q' });
            }
          } else {
            if (rights.indexOf('k') !== -1 && !b[5] && !b[6] && b[7] === 'r' &&
                !attacked(state, 4, enemy) && !attacked(state, 5, enemy) && !attacked(state, 6, enemy)) {
              push(4, 6, { castle: 'K' });
            }
            if (rights.indexOf('q') !== -1 && !b[3] && !b[2] && !b[1] && b[0] === 'r' &&
                !attacked(state, 4, enemy) && !attacked(state, 3, enemy) && !attacked(state, 2, enemy)) {
              push(4, 2, { castle: 'Q' });
            }
          }
        } else if (type === 'K' && size === 6) {
          // Учебная рокировка 6x6.
          // Короткая: король c1 + ладья f1 -> король e1, ладья d1.
          // Длинная: король d1 + ладья a1 -> король b1, ладья c1.
          var foe = white ? 'b' : 'w';
          var cr = state.castling;
          if (white) {
            if (cr.indexOf('K') !== -1 && b[32] === 'K' && !b[33] && !b[34] && b[35] === 'R' &&
                !attacked(state, 32, foe) && !attacked(state, 33, foe) && !attacked(state, 34, foe)) {
              push(32, 34, { castle: 'K' });
            }
            if (cr.indexOf('Q') !== -1 && b[33] === 'K' && !b[32] && !b[31] && b[30] === 'R' &&
                !attacked(state, 33, foe) && !attacked(state, 32, foe) && !attacked(state, 31, foe)) {
              push(33, 31, { castle: 'Q' });
            }
          } else {
            if (cr.indexOf('k') !== -1 && b[2] === 'k' && !b[3] && !b[4] && b[5] === 'r' &&
                !attacked(state, 2, foe) && !attacked(state, 3, foe) && !attacked(state, 4, foe)) {
              push(2, 4, { castle: 'K' });
            }
            if (cr.indexOf('q') !== -1 && b[3] === 'k' && !b[2] && !b[1] && b[0] === 'r' &&
                !attacked(state, 3, foe) && !attacked(state, 2, foe) && !attacked(state, 1, foe)) {
              push(3, 1, { castle: 'Q' });
            }
          }
        }
      } else {
        var dirs = type === 'R' ? ROOK_D : type === 'B' ? BISHOP_D : ROOK_D.concat(BISHOP_D);
        for (var d = 0; d < dirs.length; d++) {
          rr = r + dirs[d][0]; cc = c + dirs[d][1];
          while (inBoard(size, rr, cc)) {
            to = rr * size + cc;
            var t = b[to];
            if (t) {
              if (isWhitePiece(t) !== white) push(from, to);
              break;
            }
            push(from, to);
            rr += dirs[d][0]; cc += dirs[d][1];
          }
        }
      }
    }

    return moves;
  }

  function applyMove(state, m) {
    var size = state.size;
    var b = state.board.slice();
    var piece = b[m.from];
    if (!piece) return state;
    var white = isWhitePiece(piece);

    b[m.from] = null;

    if (m.ep) {
      b[rankOf(size, m.from) * size + fileOf(size, m.to)] = null;
    }

    b[m.to] = m.promo ? (white ? m.promo : m.promo.toLowerCase()) : piece;

    if (m.castle === 'K') { b[m.from + 1] = b[m.from + 3]; b[m.from + 3] = null; }
    if (m.castle === 'Q') {
      if (size === 6) {
        b[m.from - 1] = b[m.from - 3];
        b[m.from - 3] = null;
      } else {
        b[m.from - 1] = b[m.from - 4];
        b[m.from - 4] = null;
      }
    }

    var castling = state.castling;
    function strip(ch) { castling = castling.replace(ch, ''); }
    if (piece === 'K') { strip('K'); strip('Q'); }
    if (piece === 'k') { strip('k'); strip('q'); }
    if (size === 8) {
      if (m.from === 63 || m.to === 63) strip('K');
      if (m.from === 56 || m.to === 56) strip('Q');
      if (m.from === 7 || m.to === 7) strip('k');
      if (m.from === 0 || m.to === 0) strip('q');
    } else if (size === 6) {
      if (m.from === 35 || m.to === 35) strip('K');
      if (m.from === 30 || m.to === 30) strip('Q');
      if (m.from === 5 || m.to === 5) strip('k');
      if (m.from === 0 || m.to === 0) strip('q');
    }

    var isPawn = piece.toUpperCase() === 'P';
    var ep = m.double ? (m.from + m.to) / 2 : -1;

    return {
      size: size,
      board: b,
      turn: other(state.turn),
      castling: castling,
      ep: ep,
      halfmove: (isPawn || m.captured) ? 0 : state.halfmove + 1,
      fullmove: state.turn === 'b' ? state.fullmove + 1 : state.fullmove
    };
  }

  function legalMoves(state) {
    var pseudo = genPseudo(state);
    var result = [];
    var mover = state.turn;
    var enemy = other(mover);

    for (var i = 0; i < pseudo.length; i++) {
      var m = pseudo[i];
      var next = applyMove(state, m);
      var ks = kingSquare(next.board, mover === 'w');
      if (ks === -1 || !attacked(next, ks, enemy)) result.push(m);
    }

    return result;
  }

  function movesFrom(state, square) {
    return legalMoves(state).filter(function (m) { return m.from === square; });
  }

  function status(state) {
    var moves = legalMoves(state);
    if (!moves.length) {
      var check = inCheck(state, state.turn);
      return {
        over: true,
        moves: moves,
        check: check,
        result: check ? (state.turn === 'w' ? '0-1' : '1-0') : '1/2-1/2',
        reason: check ? 'checkmate' : 'stalemate'
      };
    }
    return { over: false, moves: moves, check: inCheck(state, state.turn), result: null, reason: null };
  }

  /* ---------- Нотация ---------- */

  function sanOf(state, m, legal) {
    var size = state.size;
    var next = applyMove(state, m);
    var nextStatus = status(next);
    var suffix = '';
    if (nextStatus.over && nextStatus.reason === 'checkmate') suffix = '#';
    else if (nextStatus.check) suffix = '+';

    if (m.castle === 'K') return 'O-O' + suffix;
    if (m.castle === 'Q') return 'O-O-O' + suffix;

    var type = m.piece.toUpperCase();
    var s = '';

    if (type === 'P') {
      if (m.captured) s += FILES[fileOf(size, m.from)];
    } else {
      s += type;
      var rivals = (legal || []).filter(function (x) {
        return x.from !== m.from && x.to === m.to && x.piece === m.piece;
      });
      if (rivals.length) {
        var sameFile = rivals.some(function (x) { return fileOf(size, x.from) === fileOf(size, m.from); });
        var sameRank = rivals.some(function (x) { return rankOf(size, x.from) === rankOf(size, m.from); });
        if (!sameFile) s += FILES[fileOf(size, m.from)];
        else if (!sameRank) s += String(size - rankOf(size, m.from));
        else s += nameOf(size, m.from);
      }
    }

    if (m.captured) s += 'x';
    s += nameOf(size, m.to);
    if (m.promo) s += '=' + m.promo;
    return s + suffix;
  }

  /* ---------- Диагностика ---------- */

  function perft(state, depth) {
    if (depth === 0) return 1;
    var moves = legalMoves(state);
    if (depth === 1) return moves.length;
    var total = 0;
    for (var i = 0; i < moves.length; i++) total += perft(applyMove(state, moves[i]), depth - 1);
    return total;
  }

  return {
    START_FEN: START_FEN,
    FILES: FILES,
    parseFen: parseFen,
    attacked: attacked,
    inCheck: inCheck,
    kingSquare: kingSquare,
    legalMoves: legalMoves,
    movesFrom: movesFrom,
    applyMove: applyMove,
    status: status,
    sanOf: sanOf,
    nameOf: nameOf,
    squareOf: squareOf,
    rankOf: rankOf,
    fileOf: fileOf,
    isWhitePiece: isWhitePiece,
    perft: perft
  };
});
