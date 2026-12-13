/*
 * Go rules, Monte-Carlo tree search and scoring.
 * Plain ES2015 (no modules, no optional chaining) so it runs on old TV WebViews,
 * inside Web Workers (importScripts) and in Node for tests.
 */
(function (root) {
  'use strict';

  var EMPTY = 0, BLACK = 1, WHITE = 2, PASS = -1;
  function opponent(c) { return 3 - c; }

  // ---------------------------------------------------------------- RNG
  function Rng(seed) {
    this.s = (seed >>> 0) || 0x9e3779b9;
  }
  Rng.prototype.next = function () { // xorshift32 -> [0, 2^32)
    var x = this.s;
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    this.s = x;
    return x;
  };
  Rng.prototype.int = function (n) { return this.next() % n; };
  Rng.prototype.float = function () { return this.next() / 4294967296; };

  // -------------------------------------------------------------- Board
  var tables = {};
  function getTables(size) {
    if (tables[size]) return tables[size];
    var area = size * size, nb = [], dg = [];
    for (var p = 0; p < area; p++) {
      var x = p % size, y = (p / size) | 0, a = [], d = [];
      if (x > 0) a.push(p - 1);
      if (x < size - 1) a.push(p + 1);
      if (y > 0) a.push(p - size);
      if (y < size - 1) a.push(p + size);
      if (x > 0 && y > 0) d.push(p - size - 1);
      if (x < size - 1 && y > 0) d.push(p - size + 1);
      if (x > 0 && y < size - 1) d.push(p + size - 1);
      if (x < size - 1 && y < size - 1) d.push(p + size + 1);
      nb.push(a); dg.push(d);
    }
    tables[size] = { nb: nb, dg: dg };
    return tables[size];
  }

  function Board(size) {
    this.size = size;
    this.area = size * size;
    this.cells = new Uint8Array(this.area);
    this.ko = -1;
    this.toMove = BLACK;
    this.passes = 0;
    this.moveCount = 0;
    this.capB = 0; // stones captured by black
    this.capW = 0;
    this.lastMove = PASS;
    this.lastCaptured = []; // points captured by the last move (for animation)
    var t = getTables(size);
    this.nb = t.nb;
    this.dg = t.dg;
    this._mark = new Uint32Array(this.area);
    this._gen = 0;
    this._stack = new Int32Array(this.area);
    this._group = new Int32Array(this.area);
    this._gsize = 0;
  }

  Board.prototype.point = function (x, y) { return y * this.size + x; };
  Board.prototype.x = function (p) { return p % this.size; };
  Board.prototype.y = function (p) { return (p / this.size) | 0; };
  Board.prototype.isOver = function () { return this.passes >= 2; };

  Board.prototype.copy = function () {
    var b = new Board(this.size);
    this.copyInto(b);
    return b;
  };
  Board.prototype.copyInto = function (b) {
    b.cells.set(this.cells);
    b.ko = this.ko; b.toMove = this.toMove; b.passes = this.passes;
    b.moveCount = this.moveCount; b.capB = this.capB; b.capW = this.capW;
    b.lastMove = this.lastMove; b.lastCaptured = this.lastCaptured;
  };
  Board.prototype.toJSON = function () {
    return {
      size: this.size, cells: Array.prototype.slice.call(this.cells), ko: this.ko, toMove: this.toMove,
      passes: this.passes, moveCount: this.moveCount, capB: this.capB, capW: this.capW, lastMove: this.lastMove,
    };
  };
  Board.fromJSON = function (o) {
    var b = new Board(o.size);
    b.cells.set(o.cells);
    b.ko = o.ko; b.toMove = o.toMove; b.passes = o.passes; b.moveCount = o.moveCount;
    b.capB = o.capB; b.capW = o.capW; b.lastMove = o.lastMove;
    return b;
  };
  Board.prototype.setup = function (p, c) { this.cells[p] = c; };
  Board.prototype.setToMove = function (c) { this.toMove = c; this.ko = -1; this.passes = 0; };

  Board.prototype._nextGen = function () {
    if (++this._gen === 0xffffffff) { this._mark.fill(0); this._gen = 1; }
    return this._gen;
  };

  /** Liberties of the group at p (stops at limit). Group stones left in _group[0.._gsize). */
  Board.prototype.liberties = function (p, limit) {
    if (limit === undefined) limit = 1e9;
    var cells = this.cells, mark = this._mark, stack = this._stack, group = this._group, nb = this.nb;
    var color = cells[p], gen = this._nextGen(), sp = 0, gs = 0, libs = 0;
    stack[sp++] = p; mark[p] = gen;
    while (sp > 0) {
      var s = stack[--sp];
      group[gs++] = s;
      var ns = nb[s];
      for (var i = 0; i < ns.length; i++) {
        var n = ns[i];
        if (mark[n] === gen) continue;
        var c = cells[n];
        if (c === EMPTY) {
          mark[n] = gen;
          if (++libs >= limit) { this._gsize = gs; return libs; }
        } else if (c === color) {
          mark[n] = gen; stack[sp++] = n;
        }
      }
    }
    this._gsize = gs;
    return libs;
  };

  Board.prototype.groupOf = function (p) {
    if (this.cells[p] === EMPTY) return [];
    this.liberties(p);
    return Array.prototype.slice.call(this._group, 0, this._gsize);
  };

  Board.prototype.libertiesIfPlayed = function (p, color, limit) {
    this.cells[p] = color;
    var l = this.liberties(p, limit || 3);
    this.cells[p] = EMPTY;
    return l;
  };

  Board.prototype.isLegal = function (p, color) {
    if (color === undefined) color = this.toMove;
    if (p === PASS) return true;
    if (p < 0 || p >= this.area || this.cells[p] !== EMPTY) return false;
    if (p === this.ko && color === this.toMove) return false;
    var ns = this.nb[p], i;
    for (i = 0; i < ns.length; i++) if (this.cells[ns[i]] === EMPTY) return true;
    var opp = opponent(color), legal = false;
    this.cells[p] = color;
    for (i = 0; i < ns.length; i++) {
      var c = this.cells[ns[i]];
      if (c === opp && this.liberties(ns[i], 1) === 0) { legal = true; break; }
      if (c === color && this.liberties(ns[i], 1) >= 1) { legal = true; break; }
    }
    this.cells[p] = EMPTY;
    return legal;
  };

  /** Plays for the side to move. trackCaptures records captured points (UI only). */
  Board.prototype.play = function (p, trackCaptures) {
    var color = this.toMove;
    if (p === PASS) {
      this.passes++; this.ko = -1; this.toMove = opponent(color);
      this.moveCount++; this.lastMove = PASS; this.lastCaptured = [];
      return true;
    }
    if (!this.isLegal(p, color)) return false;
    var opp = opponent(color), cells = this.cells, ns = this.nb[p];
    cells[p] = color;
    var captured = 0, capPoint = -1, list = trackCaptures ? [] : null;
    for (var i = 0; i < ns.length; i++) {
      var n = ns[i];
      if (cells[n] === opp && this.liberties(n, 1) === 0) {
        this.liberties(n);
        for (var j = 0; j < this._gsize; j++) {
          var s = this._group[j];
          cells[s] = EMPTY; capPoint = s;
          if (list) list.push(s);
        }
        captured += this._gsize;
      }
    }
    if (color === BLACK) this.capB += captured; else this.capW += captured;
    this.ko = -1;
    if (captured === 1) {
      var libs = this.liberties(p, 2);
      if (this._gsize === 1 && libs === 1) this.ko = capPoint;
    }
    this.passes = 0; this.toMove = opp; this.moveCount++; this.lastMove = p;
    this.lastCaptured = list || [];
    return true;
  };

  Board.prototype.isEyeLike = function (p, color) {
    if (this.cells[p] !== EMPTY) return false;
    var ns = this.nb[p], i;
    for (i = 0; i < ns.length; i++) if (this.cells[ns[i]] !== color) return false;
    var opp = opponent(color), ds = this.dg[p], bad = 0;
    for (i = 0; i < ds.length; i++) if (this.cells[ds[i]] === opp) bad++;
    return ds.length < 4 ? bad === 0 : bad < 2;
  };

  /** Owner of every point under area scoring (all stones alive). */
  Board.prototype.areaOwnership = function () {
    var area = this.area, owner = new Uint8Array(area), cells = this.cells;
    var mark = this._mark, stack = this._stack, group = this._group, nb = this.nb;
    var gen = this._nextGen();
    for (var p = 0; p < area; p++) {
      var c = cells[p];
      if (c !== EMPTY) { owner[p] = c; continue; }
      if (mark[p] === gen) continue;
      var sp = 0, gs = 0, borders = 0;
      stack[sp++] = p; mark[p] = gen;
      while (sp > 0) {
        var s = stack[--sp];
        group[gs++] = s;
        var ns = nb[s];
        for (var i = 0; i < ns.length; i++) {
          var n = ns[i], nc = cells[n];
          if (nc === EMPTY) { if (mark[n] !== gen) { mark[n] = gen; stack[sp++] = n; } }
          else borders |= nc;
        }
      }
      var o = borders === BLACK ? BLACK : borders === WHITE ? WHITE : EMPTY;
      for (var k = 0; k < gs; k++) owner[group[k]] = o;
    }
    return owner;
  };

  Board.prototype.areaScore = function (komi) {
    var o = this.areaOwnership(), b = 0, w = 0;
    for (var i = 0; i < o.length; i++) { if (o[i] === BLACK) b++; else if (o[i] === WHITE) w++; }
    return b - w - komi;
  };

  Board.prototype.starPoints = function () {
    var s = this.size, self = this;
    if (s === 9) return [[2, 2], [6, 2], [4, 4], [2, 6], [6, 6]].map(function (a) { return self.point(a[0], a[1]); });
    var l = s === 19 ? [3, 9, 15] : s === 13 ? [3, 6, 9] : [];
    var out = [];
    l.forEach(function (y) { l.forEach(function (x) { out.push(self.point(x, y)); }); });
    return out;
  };

  Board.prototype.coordName = function (p) {
    if (p === PASS) return 'Pass';
    return 'ABCDEFGHJKLMNOPQRST'.charAt(this.x(p)) + (this.size - this.y(p));
  };

  // ------------------------------------------------------------ Patterns
  /*
   * MoGo-style 3x3 shape patterns (as popularised by Michi). The centre is the
   * candidate move for X (the side to move). X = mine, O = opponent,
   * . = empty, # = off the board, x = not mine, o = not opponent, ? = any.
   * They are expanded once into a 4^8 lookup table indexed by the 8
   * neighbours, for every rotation, reflection and colour swap.
   */
  var PATTERN_SRC = [
    'XOX...???', 'XO....?.?', 'XO?X..x.?', '.O.X.....',            // hane / katatsuke
    'XO?O.o?o?', 'XO?O.X???', '?X?O.Oooo', 'OX?o.O???',            // cuts
    'X.?O.?##?', 'OX?X.O###', '?X?x.O###', '?XOx.x###', '?OXX.O###', // edge
  ];
  var PAT = null;
  var VAL = { 'X': [1], 'O': [2], '.': [0], '#': [3], 'x': [0, 2, 3], 'o': [0, 1, 3], '?': [0, 1, 2, 3] };
  function buildPatterns() {
    PAT = new Uint8Array(65536);
    // Cell order of the 8 neighbours in a 3x3 grid read row by row, centre skipped.
    var cellsIdx = [0, 1, 2, 3, 5, 6, 7, 8];
    function transforms(src) {
      var g = src.split(''), out = [], seen = {};
      function rot(a) { return [a[6], a[3], a[0], a[7], a[4], a[1], a[8], a[5], a[2]]; }
      function flip(a) { return [a[2], a[1], a[0], a[5], a[4], a[3], a[8], a[7], a[6]]; }
      function swap(a) { return a.map(function (c) { return { X: 'O', O: 'X', x: 'o', o: 'x' }[c] || c; }); }
      var cur = g;
      for (var r = 0; r < 4; r++) {
        [cur, flip(cur)].forEach(function (a) {
          [a, swap(a)].forEach(function (b) { var k = b.join(''); if (!seen[k]) { seen[k] = 1; out.push(b); } });
        });
        cur = rot(cur);
      }
      return out;
    }
    PATTERN_SRC.forEach(function (src) {
      transforms(src).forEach(function (t) {
        (function fill(i, code) {
          if (i === 8) { PAT[code] = 1; return; }
          var opts = VAL[t[cellsIdx[i]]];
          for (var k = 0; k < opts.length; k++) fill(i + 1, code | (opts[k] << (2 * i)));
        })(0, 0);
      });
    });
  }

  /** 3x3 neighbourhood code of p relative to color (1 mine, 2 opponent, 3 edge). */
  function envCode(board, p, color) {
    var size = board.size, x = p % size, y = (p / size) | 0, cells = board.cells, code = 0, i = 0;
    for (var dy = -1; dy <= 1; dy++) {
      for (var dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        var xx = x + dx, yy = y + dy, v;
        if (xx < 0 || yy < 0 || xx >= size || yy >= size) v = 3;
        else { var c = cells[yy * size + xx]; v = c === EMPTY ? 0 : c === color ? 1 : 2; }
        code |= v << (2 * i); i++;
      }
    }
    return code;
  }
  function matchesPattern(board, p, color) {
    if (!PAT) buildPatterns();
    return PAT[envCode(board, p, color)] === 1;
  }

  // ------------------------------------------------------------ Playout
  /*
   * Playout policy, in order:
   *  1. answer the last move tactically: capture a group it left in atari,
   *     or save one of our groups next to it that is in atari;
   *  2. a good 3x3 shape next to the last two moves;
   *  3. a random move that does not fill our own eye and, most of the time,
   *     is not a self-atari.
   */
  function Playout(rng) {
    this.rng = rng;
    this.cand = new Int32Array(361);
    this.moves = new Int32Array(1200);   // moves played in the last run (for RAVE)
    this.colors = new Uint8Array(1200);
    this.length = 0;
    if (!PAT) buildPatterns();
  }

  Playout.prototype.run = function (board, komi) {
    var max = board.area * 3, n = 0, prev = PASS, moves = this.moves, colors = this.colors;
    while (!board.isOver() && n < max) {
      var color = board.toMove, p = this.choose(board, prev);
      prev = board.lastMove;
      board.play(p);
      if (n < 1200) { moves[n] = p; colors[n] = color; }
      n++;
    }
    this.length = Math.min(n, 1200);
    return board.areaScore(komi) > 0 ? BLACK : WHITE;
  };

  Playout.prototype.choose = function (board, prev) {
    if (prev === undefined) prev = PASS;
    var color = board.toMove, rng = this.rng, last = board.lastMove, q;
    if (last !== PASS && board.cells[last] !== EMPTY && rng.int(100) < 90) {
      q = this.tactical(board, color, last);
      if (q !== null) return q;
    }
    if (rng.int(100) < 95) {
      q = this.patternMove(board, color, last, prev);
      if (q !== null) return q;
    }
    return this.randomMove(board, color);
  };

  Playout.prototype.singleLiberty = function (board, p) {
    var g = board.groupOf(p);
    for (var i = 0; i < g.length; i++) {
      var ns = board.nb[g[i]];
      for (var j = 0; j < ns.length; j++) if (board.cells[ns[j]] === EMPTY) return ns[j];
    }
    return -1;
  };

  /** Capture what the last move left in atari, or rescue our stones next to it. */
  Playout.prototype.tactical = function (board, color, last) {
    var lib, ns = board.nb[last], i;
    if (board.liberties(last, 2) === 1) {
      lib = this.singleLiberty(board, last);
      if (lib >= 0 && board.isLegal(lib, color)) return lib;
    }
    for (i = 0; i < ns.length; i++) {
      var n = ns[i];
      if (board.cells[n] !== color || board.liberties(n, 2) !== 1) continue;
      // Counter-capture an enemy group touching ours that is itself in atari.
      var g = board.groupOf(n);
      for (var k = 0; k < g.length; k++) {
        var gn = board.nb[g[k]];
        for (var j = 0; j < gn.length; j++) {
          var e = gn[j];
          if (board.cells[e] === opponent(color) && board.liberties(e, 2) === 1) {
            lib = this.singleLiberty(board, e);
            if (lib >= 0 && board.isLegal(lib, color)) return lib;
          }
        }
      }
      lib = this.singleLiberty(board, n);
      if (lib >= 0 && board.isLegal(lib, color) && board.libertiesIfPlayed(lib, color, 3) >= 3) return lib;
    }
    return null;
  };

  Playout.prototype.patternMove = function (board, color, last, prev) {
    var cand = this.cand, n = 0, cells = board.cells;
    for (var t = 0; t < 2; t++) {
      var m = t === 0 ? last : prev;
      if (m === PASS || m < 0) continue;
      var lists = [board.nb[m], board.dg[m]];
      for (var l = 0; l < 2; l++) {
        var ns = lists[l];
        for (var i = 0; i < ns.length; i++) {
          var q = ns[i];
          if (cells[q] !== EMPTY || PAT[envCode(board, q, color)] !== 1) continue;
          cand[n++] = q;
        }
      }
    }
    while (n > 0) {
      var k = this.rng.int(n), p = cand[k];
      if (board.isLegal(p, color) && !board.isEyeLike(p, color) && board.libertiesIfPlayed(p, color, 2) >= 2) return p;
      cand[k] = cand[--n];
    }
    return null;
  };

  Playout.prototype.randomMove = function (board, color) {
    var cells = board.cells, cand = this.cand, n = 0, rng = this.rng, fallback = PASS;
    for (var p = 0; p < board.area; p++) if (cells[p] === EMPTY) cand[n++] = p;
    while (n > 0) {
      var i = rng.int(n), q = cand[i];
      cand[i] = cand[--n];
      if (board.isEyeLike(q, color) || !board.isLegal(q, color)) continue;
      // Avoid self-atari of more than one stone (a single-stone throw-in is fine).
      if (board.libertiesIfPlayed(q, color, 2) < 2 && board._gsize > 1) {
        if (fallback === PASS) fallback = q;
        if (rng.int(100) < 95) continue;
      }
      return q;
    }
    return fallback;
  };

  // --------------------------------------------------------------- MCTS
  /*
   * UCT with RAVE (all-moves-as-first) and knowledge priors. A child's value
   * blends its own win rate with its AMAF win rate; the AMAF weight fades as
   * real visits accumulate (beta schedule from Gelly & Silver).
   */
  var RAVE_EQUIV = 3000, EXPAND_VISITS = 4, UCB_C = 0.15;

  function Node(move, parent, player, pv, pw) {
    this.move = move; this.parent = parent; this.player = player;
    this.prior = pv; this.priorWins = pw; this.visits = pv; this.wins = pw;
    this.av = 0; this.aw = 0;
    this.children = null;
  }

  /** allowPass=false: the tree only passes when there is no other legal move. */
  function Mcts(komi, seed, allowPass) {
    this.komi = komi;
    this.rng = new Rng(seed);
    this.allowPass = allowPass !== false;
  }

  /** Search; returns {visits: Float64Array(area), wins, passVisits, passWins, playouts}. */
  Mcts.prototype.search = function (rootBoard, maxPlayouts, maxMillis) {
    var deadline = Date.now() + maxMillis, area = rootBoard.area;
    var root = new Node(rootBoard.lastMove, null, opponent(rootBoard.toMove), 0, 0);
    var scratch = new Board(rootBoard.size), playout = new Playout(this.rng), n = 0;
    var path = [], seqM = new Int32Array(1400), seqC = new Uint8Array(1400);
    var owner = new Uint8Array(area + 1), stamp = new Uint32Array(area + 1), gen = 0;
    this.expand(root, rootBoard);
    while (n < maxPlayouts && ((n & 15) !== 0 || Date.now() < deadline)) {
      rootBoard.copyInto(scratch);
      var node = root, depth = 0;
      path.length = 0; path.push(root);
      while (!scratch.isOver()) {
        if (node.children === null) {
          if (node.visits - node.prior < EXPAND_VISITS) break;
          this.expand(node, scratch);
        }
        var color = scratch.toMove;
        node = this.select(node);
        scratch.play(node.move);
        seqM[depth] = node.move; seqC[depth] = color; depth++;
        path.push(node);
      }
      var winner = playout.run(scratch, this.komi);
      // Append the playout to the move sequence.
      var len = depth, pm = playout.moves, pc = playout.colors;
      for (var k = 0; k < playout.length && len < 1400; k++) { seqM[len] = pm[k]; seqC[len] = pc[k]; len++; }
      // Backup: real statistics along the path...
      for (var d = 0; d < path.length; d++) {
        var b = path[d];
        b.visits++;
        if (winner === b.player) b.wins++;
      }
      // ...and AMAF statistics for the children of every node on the path:
      // a child "was played" if its move was first played by its colour later on.
      if (++gen === 0xffffffff) { stamp.fill(0); gen = 1; }
      for (var i = len - 1; i >= 0; i--) {
        var mv = seqM[i] === PASS ? area : seqM[i];
        stamp[mv] = gen; owner[mv] = seqC[i];
        if (i < path.length) {
          var ch = path[i].children;
          if (ch) {
            for (var c = 0; c < ch.length; c++) {
              var cm = ch[c].move === PASS ? area : ch[c].move;
              if (stamp[cm] === gen && owner[cm] === ch[c].player) {
                ch[c].av++;
                if (winner === ch[c].player) ch[c].aw++;
              }
            }
          }
        }
      }
      n++;
    }
    var visits = new Float64Array(area), wins = new Float64Array(area), pv = 0, pw = 0;
    var rc = root.children || [];
    for (var j = 0; j < rc.length; j++) {
      var cc = rc[j], v = cc.visits - cc.prior, w = Math.max(0, Math.min(v, cc.wins - cc.priorWins));
      if (cc.move === PASS) { pv = v; pw = w; } else { visits[cc.move] = v; wins[cc.move] = w; }
    }
    return { visits: visits, wins: wins, passVisits: pv, passWins: pw, playouts: n };
  };

  Mcts.prototype.expand = function (node, board) {
    if (!PAT) buildPatterns();
    var color = board.toMove, opp = opponent(color), early = board.moveCount < board.area / 4;
    var last = board.lastMove, size = board.size, list = [];
    var near = {};
    if (last !== PASS) {
      board.nb[last].forEach(function (q) { near[q] = 2; });
      board.dg[last].forEach(function (q) { near[q] = 2; });
      var lx = last % size, ly = (last / size) | 0;
      for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) {
        var xx = lx + dx, yy = ly + dy;
        if (xx >= 0 && yy >= 0 && xx < size && yy < size && !near[yy * size + xx]) near[yy * size + xx] = 1;
      }
    }
    for (var p = 0; p < board.area; p++) {
      if (board.cells[p] !== EMPTY || board.isEyeLike(p, color) || !board.isLegal(p, color)) continue;
      var pv = 10, pw = 5, captures = 0, saves = false, ns = board.nb[p];
      for (var i = 0; i < ns.length; i++) {
        var c = board.cells[ns[i]];
        if (c === opp && board.liberties(ns[i], 2) === 1) captures += board._gsize;
        if (c === color && board.liberties(ns[i], 2) === 1) saves = true;
      }
      var after = board.libertiesIfPlayed(p, color, 3), groupSize = board._gsize;
      // Priors: random playouts undervalue captures and escapes.
      if (captures) { pv += 30; pw += captures > 1 ? 30 : 26; }
      else if (saves && after >= 2) { pv += 30; pw += after >= 3 ? 26 : 20; }
      else if (after === 1) { pv += 15; pw += groupSize > 1 ? 0 : 3; }
      if (PAT[envCode(board, p, color)] === 1) { pv += 10; pw += 7; }
      if (near[p] === 2) { pv += 6; pw += 4; } else if (near[p] === 1) { pv += 4; pw += 2.5; }
      var x = p % size, y = (p / size) | 0, line = Math.min(x, y, size - 1 - x, size - 1 - y);
      if (line <= 1) {
        // First/second line moves far from anything are usually small.
        var lonely = true;
        for (var ddy = -2; ddy <= 2 && lonely; ddy++) for (var ddx = -2; ddx <= 2; ddx++) {
          var ax = x + ddx, ay = y + ddy;
          if (ax >= 0 && ay >= 0 && ax < size && ay < size && board.cells[ay * size + ax] !== EMPTY) { lonely = false; break; }
        }
        if (lonely) { pv += 10; pw += line === 0 ? 0 : 2; }
      } else if (early && (line === 2 || (line === 3 && size >= 13))) { pv += 6; pw += 4.5; }
      if (pw < 0) pw = 0; if (pw > pv) pw = pv;
      list.push(new Node(p, node, color, pv, pw));
    }
    if ((this.allowPass && list.length < board.area / 4) || list.length === 0) list.push(new Node(PASS, node, color, 10, 3));
    node.children = list;
  };

  Mcts.prototype.select = function (node) {
    var ch = node.children, i, total = 0;
    for (i = 0; i < ch.length; i++) total += ch[i].visits;
    var logN = Math.log(Math.max(1, total)), best = ch[0], bestScore = -Infinity;
    for (i = 0; i < ch.length; i++) {
      var c = ch[i], q = c.wins / c.visits, s;
      if (c.av > 0) {
        var real = c.visits, beta = c.av / (c.av + real + real * c.av / RAVE_EQUIV);
        s = (1 - beta) * q + beta * (c.aw / c.av);
      } else s = q;
      s += UCB_C * Math.sqrt(logN / c.visits);
      if (s > bestScore) { bestScore = s; best = c; }
    }
    return best;
  };

  // ------------------------------------------------------------- Scorer
  /** Estimates the final result, detecting dead stones with playouts. */
  function estimateScore(board, komi, playouts, seed) {
    playouts = playouts || 300;
    var rng = new Rng(seed || 12345), area = board.area, blackOwn = new Float64Array(area);
    var scratch = new Board(board.size), po = new Playout(rng);
    for (var k = 0; k < playouts; k++) {
      board.copyInto(scratch);
      scratch.setToMove(board.toMove);
      po.run(scratch, komi);
      var own = scratch.areaOwnership();
      for (var p = 0; p < area; p++) if (own[p] === BLACK) blackOwn[p]++;
    }
    var dead = new Uint8Array(area), seen = new Uint8Array(area), cleaned = board.copy();
    for (var q = 0; q < area; q++) {
      var c = board.cells[q];
      if (c === EMPTY || seen[q]) continue;
      var g = board.groupOf(q), deadCount = 0;
      for (var i = 0; i < g.length; i++) {
        var r = blackOwn[g[i]] / playouts;
        var mine = c === BLACK ? r : 1 - r;
        if (mine < 0.3) deadCount++;
      }
      var isDead = deadCount * 2 > g.length;
      for (i = 0; i < g.length; i++) { seen[g[i]] = 1; dead[g[i]] = isDead ? 1 : 0; if (isDead) cleaned.setup(g[i], EMPTY); }
    }
    var owner = cleaned.areaOwnership(), b = 0, w = 0, prob = new Float32Array(area);
    for (var z = 0; z < area; z++) {
      if (owner[z] === BLACK) b++; else if (owner[z] === WHITE) w++;
      prob[z] = blackOwn[z] / playouts;
    }
    var score = b - w - komi;
    return { score: score, black: b, white: w, owner: owner, dead: dead, prob: prob, winner: score > 0 ? BLACK : WHITE };
  }

  /**
   * Automatic judging. est comes from estimateScore (prob = how often each
   * point ended up black in the playouts). Points owned by one side in at
   * least 90% of playouts are "settled"; the rest are uncertain.
   *   mode 'end':  the game is over when almost nothing is left to decide
   *                and the uncertain points could not change the winner.
   *   mode 'lead': stop as soon as the uncertain points could not change
   *                the winner (a big lead), from 30% of the board filled.
   * Returns {decided, winner, settledLead, uncertain}.
   */
  function judge(est, komi, mode, board) {
    var area = board.area, b = 0, w = 0, u = 0, expected = -komi;
    for (var i = 0; i < area; i++) {
      var p = est.prob[i];
      expected += 2 * p - 1;
      if (p >= 0.9) b++; else if (p <= 0.1) w++; else u++;
    }
    var lead = b - w - komi, safe = Math.abs(lead) > u, winner = lead > 0 ? BLACK : WHITE;
    var decided = false;
    if (mode === 'end') decided = safe && u <= Math.max(2, Math.round(area * 0.03));
    else if (mode === 'lead' && board.moveCount >= area * 0.3) {
      // Either the settled points already decide it, or the expected margin is huge.
      var big = Math.abs(expected) >= Math.max(15, Math.round(area * 0.15));
      if (safe) decided = true;
      else if (big) { decided = true; winner = expected > 0 ? BLACK : WHITE; }
    }
    return { decided: decided, winner: winner, settledLead: lead, expectedLead: Math.round(expected * 2) / 2, uncertain: u };
  }

  /** Standard handicap stone points (black), for 2-9 stones. */
  function handicapPoints(size, n) {
    if (n < 2) return [];
    var k = size >= 13 ? 3 : 2, e = size - 1 - k, m = (size - 1) / 2;
    var tr = [e, k], bl = [k, e], br = [e, e], tl = [k, k], c = [m, m], l = [k, m], r = [e, m], t = [m, k], bt = [m, e];
    var table = {
      2: [tr, bl], 3: [tr, bl, br], 4: [tr, bl, br, tl], 5: [tr, bl, br, tl, c],
      6: [tr, bl, br, tl, l, r], 7: [tr, bl, br, tl, l, r, c], 8: [tr, bl, br, tl, l, r, t, bt], 9: [tr, bl, br, tl, l, r, t, bt, c],
    };
    var max = size >= 13 ? 9 : 5;
    return (table[Math.min(n, max)] || []).map(function (a) { return a[1] * size + a[0]; });
  }

  /** True if color has any legal move that does not fill its own eye. */
  function hasUsefulMove(board, color) {
    for (var p = 0; p < board.area; p++) {
      if (board.cells[p] === EMPTY && !board.isEyeLike(p, color) && board.isLegal(p, color)) return true;
    }
    return false;
  }

  // ---------------------------------------------------- difficulties etc.
  /*
   * Strength by international kyu rank (30 = just learned the rules).
   * Anchors come from tools/calibrate.js on 13x13 (see docs/calibration.md):
   * self-play matches between neighbouring settings give Elo gaps, the weakest
   * setting is pinned at 30 kyu and the strong end is pinned by matches
   * against GNU Go 3.8 (taken as about 9 kyu). Ranks in between are
   * interpolated (log playouts, linear temperature / blunder rate).
   * Approximate: a rank is roughly one handicap stone.
   */
  var KYU_ANCHORS = [
    { kyu: 30, playouts: 100, temp: 2.0, eps: 0.5 },
    { kyu: 28.8, playouts: 100, temp: 2.0, eps: 0.25 },
    { kyu: 26.4, playouts: 200, temp: 1.0, eps: 0.1 },
    { kyu: 22.1, playouts: 300, temp: 0.5, eps: 0 },
    { kyu: 17.7, playouts: 600, temp: 0.35, eps: 0 },
    { kyu: 15.3, playouts: 1000, temp: 0.2, eps: 0 },
    { kyu: 12.5, playouts: 3000, temp: 0, eps: 0 },
    { kyu: 11, playouts: 10000, temp: 0, eps: 0 },
    { kyu: 10, playouts: 25000, temp: 0, eps: 0 },
  ];
  var MIN_KYU = 10, MAX_KYU = 30;
  function strength(kyu) {
    kyu = Math.max(MIN_KYU, Math.min(MAX_KYU, Math.round(kyu)));
    var a = KYU_ANCHORS, i = 0;
    while (i < a.length - 2 && a[i + 1].kyu >= kyu) i++;
    var lo = a[i], hi = a[i + 1], f = Math.max(0, Math.min(1, (lo.kyu - kyu) / (lo.kyu - hi.kyu)));
    var playouts = Math.round(Math.exp(Math.log(lo.playouts) * (1 - f) + Math.log(hi.playouts) * f));
    return {
      kyu: kyu, label: kyu + ' 級', playouts: playouts,
      temp: lo.temp * (1 - f) + hi.temp * f, eps: lo.eps * (1 - f) + hi.eps * f,
      millis: Math.min(15000, 500 + playouts * 0.7),
    };
  }

  /** Merges search results from several workers and picks a move. */
  function decide(board, results, difficulty, rng, allowPass) {
    var area = board.area, visits = new Float64Array(area), wins = new Float64Array(area), pv = 0, playouts = 0, p;
    results.forEach(function (r) {
      for (var i = 0; i < area; i++) { visits[i] += r.visits[i]; wins[i] += r.wins[i]; }
      pv += r.passVisits; playouts += r.playouts;
    });
    var best = -1, bestV = -1;
    for (p = 0; p < area; p++) if (visits[p] > bestV) { bestV = visits[p]; best = p; }
    if (bestV <= 0 || (allowPass !== false && pv > bestV)) return { type: 'pass' };
    var winRate = wins[best] / visits[best];
    rng = rng || new Rng(Date.now());
    var eps = difficulty.eps || 0;
    if (eps > 0 && rng.float() < eps) {
      // Beginner levels: sometimes just play any reasonable-looking legal move.
      var color = board.toMove, opts = [];
      for (p = 0; p < area; p++) if (board.cells[p] === EMPTY && !board.isEyeLike(p, color) && board.isLegal(p, color)) opts.push(p);
      if (opts.length) { var pick = opts[rng.int(opts.length)]; return { type: 'play', point: pick, winRate: winRate }; }
    }
    var temp = difficulty.temp || 0;
    if (temp > 0) {
      // Weaker levels: sample a move in proportion to visits^(1/temp).
      var weights = new Float64Array(area), sum = 0;
      for (p = 0; p < area; p++) if (visits[p] > 0) { weights[p] = Math.pow(visits[p] / bestV, 1 / temp); sum += weights[p]; }
      var r = rng.float() * sum;
      for (p = 0; p < area; p++) {
        if (weights[p] <= 0) continue;
        r -= weights[p];
        if (r <= 0) return { type: 'play', point: p, winRate: wins[p] / visits[p] };
      }
    }
    if (winRate < 0.06 && board.moveCount > area / 2 && playouts > 500) return { type: 'resign' };
    return { type: 'play', point: best, winRate: winRate };
  }

  var api = {
    EMPTY: EMPTY, BLACK: BLACK, WHITE: WHITE, PASS: PASS, opponent: opponent,
    Rng: Rng, Board: Board, Playout: Playout, Mcts: Mcts, matchesPattern: matchesPattern,
    estimateScore: estimateScore, decide: decide, strength: strength, MIN_KYU: MIN_KYU, MAX_KYU: MAX_KYU, KYU_ANCHORS: KYU_ANCHORS,
    judge: judge, handicapPoints: handicapPoints, hasUsefulMove: hasUsefulMove,
  };
  root.Go = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this);
