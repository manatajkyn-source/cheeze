/*
 * cheeze. ui / board-view
 * Единственное место, где доска превращается в DOM.
 * Ядро ничего не знает про этот файл.
 *
 * В React Native этот компонент заменяется на нативный <Board />,
 * а состояние (state) приходит из того же core/rules.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('../core/rules'));
  } else {
    root.CheezeUI = root.CheezeUI || {};
    root.CheezeUI.createBoard = factory(root.CheezeCore.rules);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (rules) {
  'use strict';

  var PIECE_NAME = { K: 'король', Q: 'ферзь', R: 'ладья', B: 'слон', N: 'конь', P: 'пешка' };
  var PIECE_SRC = {};
  'KQRBNP'.split('').forEach(function (type) {
    PIECE_SRC['w' + type] = 'assets/pieces/w' + type + '.svg';
    PIECE_SRC['b' + type] = 'assets/pieces/b' + type + '.svg';
  });
  var FILES = rules.FILES;

  function pieceSrc(piece) {
    if (!piece) return '';
    return PIECE_SRC[(piece === piece.toUpperCase() ? 'w' : 'b') + piece.toUpperCase()] || '';
  }

  /**
   * @param {HTMLElement} el контейнер .board
   * @param {{onSquare?: function(number)}} options
   */
  function createBoard(el, options) {
    options = options || {};
    var view = { el: el };
    var ranksEl = null;
    var filesEl = null;

    if (el.parentNode && !el.parentNode.classList.contains('board-shell')) {
      var shell = document.createElement('div');
      shell.className = 'board-shell';

      ranksEl = document.createElement('div');
      ranksEl.className = 'board-ranks';
      ranksEl.setAttribute('aria-hidden', 'true');

      filesEl = document.createElement('div');
      filesEl.className = 'board-files';
      filesEl.setAttribute('aria-hidden', 'true');

      el.parentNode.insertBefore(shell, el);
      shell.appendChild(ranksEl);
      shell.appendChild(el);
      shell.appendChild(filesEl);

      view.shell = shell;
    }

    view.ranks = ranksEl;
    view.files = filesEl;

    function describe(state, sq) {
      var size = state.size;
      var pos = FILES[sq % size] + (size - Math.floor(sq / size));
      var piece = state.board[sq];
      if (!piece) return 'Клетка ' + pos;
      var white = piece === piece.toUpperCase();
      return 'Клетка ' + pos + ', ' + (white ? 'белый ' : 'чёрный ') + PIECE_NAME[piece.toUpperCase()];
    }

    view.render = function (state, ui) {
      ui = ui || {};
      var size = state.size;
      var moves = ui.moves || [];
      var onSquare = ui.onSquare || options.onSquare;
      var interactive = ui.interactive !== false && typeof onSquare === 'function';
      var checkSquare = -1;
      var flipped = ui.orientation === 'b';
      var marks = ui.marks || [];

      el.style.gridTemplateColumns = 'repeat(' + size + ', minmax(0, 1fr))';
      el.style.gridTemplateRows = 'repeat(' + size + ', minmax(0, 1fr))';
      el.style.setProperty('--board-size', String(size));
      el.classList.toggle('board--interactive', interactive);
      el.setAttribute('aria-label', 'Доска ' + size + ' на ' + size + (flipped ? ', вид со стороны чёрных' : ''));
      el.innerHTML = '';

      if (ranksEl && filesEl) {
        ranksEl.innerHTML = '';
        filesEl.innerHTML = '';
        ranksEl.style.gridTemplateRows = 'repeat(' + size + ', minmax(0, 1fr))';
        filesEl.style.gridTemplateColumns = 'repeat(' + size + ', minmax(0, 1fr))';

        for (var ri = 0; ri < size; ri++) {
          var rankLabel = document.createElement('span');
          rankLabel.className = 'coord';
          rankLabel.textContent = String(flipped ? ri + 1 : size - ri);
          ranksEl.appendChild(rankLabel);
        }

        for (var fi = 0; fi < size; fi++) {
          var fileLabel = document.createElement('span');
          fileLabel.className = 'coord';
          fileLabel.textContent = FILES[flipped ? size - 1 - fi : fi];
          filesEl.appendChild(fileLabel);
        }
      }

      if (ui.checkColor && rules.inCheck(state, ui.checkColor)) {
        checkSquare = rules.kingSquare(state.board, ui.checkColor === 'w');
      }

      var frag = document.createDocumentFragment();
      var total = size * size;

      for (var idx = 0; idx < total; idx++) {
        var sq = flipped ? total - 1 - idx : idx;
        var r = Math.floor(sq / size);
        var c = sq % size;

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sq ' + ((r + c) % 2 ? 'sq--dark' : 'sq--light');
        btn.dataset.square = String(sq);
        btn.setAttribute('aria-label', describe(state, sq));
        btn.tabIndex = -1;

        if (ui.showLastMove !== false && ui.lastMove && (sq === ui.lastMove.from || sq === ui.lastMove.to)) {
          btn.classList.add('is-last');
        }
        if (sq === ui.selected) btn.classList.add('is-selected');
        if (sq === checkSquare) btn.classList.add('is-check');
        if (ui.hint && ui.hint.from === sq) btn.classList.add('is-hint-from');
        if (ui.hint && ui.hint.to === sq) btn.classList.add('is-hint-to');
        for (var mk = 0; mk < marks.length; mk++) {
          var mark = marks[mk];
          if (mark && (mark.from === sq || mark.to === sq)) {
            btn.classList.add('is-mark-' + (mark.kind || 'good'));
          }
        }

        var piece = state.board[sq];
        if (piece) {
          var white = piece === piece.toUpperCase();
          var img = document.createElement('img');
          img.className = 'piece ' + (white ? 'piece--w' : 'piece--b');
          img.src = pieceSrc(piece);
          img.alt = '';
          img.draggable = false;
          btn.appendChild(img);
        }

        var move = null;
        for (var i = 0; i < moves.length; i++) {
          if (moves[i].to === sq) { move = moves[i]; break; }
        }

        if (move) {
          btn.setAttribute('aria-label', btn.getAttribute('aria-label') + ', возможен ход');
          var marker = document.createElement('span');
          marker.className = move.captured ? 'capture-ring' : 'dot';
          btn.appendChild(marker);
        }

        if (interactive) {
          (function (square) {
            btn.addEventListener('click', function () { onSquare(square); });
          })(sq);
        }

        frag.appendChild(btn);
      }

      el.appendChild(frag);
    };

    return view;
  }

  createBoard.pieceSrc = pieceSrc;
  return createBoard;
});
