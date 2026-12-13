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

  // ------------------------------------------------------------ Playout
  function Playout(rng) {
    this.rng = rng;
    this.cand = new Int32Array(361);
  }

  Playout.prototype.run = function (board, komi) {
    var max = board.area * 3, moves = 0;
    while (!board.isOver() && moves < max) { board.play(this.choose(board)); moves++; }
    return board.areaScore(komi) > 0 ? BLACK : WHITE;
  };

  Playout.prototype.choose = function (board) {
    var color = board.toMove, t = this.tactical(board, color);
    if (t !== null) return t;
    var cells = board.cells, cand = this.cand, n = 0, rng = this.rng;
    for (var p = 0; p < board.area; p++) if (cells[p] === EMPTY) cand[n++] = p;
    while (n > 0) {
      var i = rng.int(n), q = cand[i];
      if (!board.isEyeLike(q, color) && board.isLegal(q, color)) return q;
      cand[i] = cand[--n];
    }
    return PASS;
  };

  Playout.prototype.singleLiberty = function (board, p) {
    var g = board.groupOf(p);
    for (var i = 0; i < g.length; i++) {
      var ns = board.nb[g[i]];
      for (var j = 0; j < ns.length; j++) if (board.cells[ns[j]] === EMPTY) return ns[j];
    }
    return -1;
  };

  Playout.prototype.tactical = function (board, color) {
    var last = board.lastMove;
    if (last === PASS || board.cells[last] === EMPTY) return null;
    if (this.rng.int(10) >= 7) return null;
    var lib;
    if (board.liberties(last, 2) === 1) {
      lib = this.singleLiberty(board, last);
      if (lib >= 0 && board.isLegal(lib, color)) return lib;
    }
    var ns = board.nb[last];
    for (var i = 0; i < ns.length; i++) {
      var n = ns[i];
      if (board.cells[n] === color && board.liberties(n, 2) === 1) {
        lib = this.singleLiberty(board, n);
        if (lib >= 0 && board.isLegal(lib, color) && board.libertiesIfPlayed(lib, color, 2) >= 2) return lib;
      }
    }
    return null;
  };

  // --------------------------------------------------------------- MCTS
  function Node(move, parent, player, pv, pw) {
    this.move = move; this.parent = parent; this.player = player;
    this.prior = pv; this.priorWins = pw; this.visits = pv; this.wins = pw; this.children = null;
  }

  /** allowPass=false: the tree only passes when there is no other legal move. */
  function Mcts(komi, seed, allowPass) {
    this.komi = komi;
    this.rng = new Rng(seed);
    this.allowPass = allowPass !== false;
  }

  /** Search; returns {visits: Float64Array(area), wins, passVisits, passWins, playouts}. */
  Mcts.prototype.search = function (rootBoard, maxPlayouts, maxMillis) {
    var deadline = Date.now() + maxMillis;
    var root = new Node(rootBoard.lastMove, null, opponent(rootBoard.toMove), 0, 0);
    var scratch = new Board(rootBoard.size), playout = new Playout(this.rng), n = 0;
    while (n < maxPlayouts && ((n & 31) !== 0 || Date.now() < deadline)) {
      rootBoard.copyInto(scratch);
      var node = root;
      while (!scratch.isOver()) {
        if (node.children === null) {
          this.expand(node, scratch);
          node = this.select(node);
          scratch.play(node.move);
          break;
        }
        node = this.select(node);
        scratch.play(node.move);
      }
      var winner = playout.run(scratch, this.komi);
      for (var b = node; b !== null; b = b.parent) {
        b.visits++;
        if (winner === b.player) b.wins++;
      }
      n++;
    }
    var area = rootBoard.area, visits = new Float64Array(area), wins = new Float64Array(area), pv = 0, pw = 0;
    var ch = root.children || [];
    for (var i = 0; i < ch.length; i++) {
      var c = ch[i], v = c.visits - c.prior, w = Math.max(0, Math.min(v, c.wins - c.priorWins));
      if (c.move === PASS) { pv = v; pw = w; } else { visits[c.move] = v; wins[c.move] = w; }
    }
    return { visits: visits, wins: wins, passVisits: pv, passWins: pw, playouts: n };
  };

  Mcts.prototype.expand = function (node, board) {
    var color = board.toMove, opp = opponent(color), early = board.moveCount < board.area / 4;
    var last = board.lastMove, size = board.size, list = [];
    var near = {};
    if (last !== PASS) {
      board.nb[last].forEach(function (q) { near[q] = 1; });
      board.dg[last].forEach(function (q) { near[q] = 1; });
    }
    for (var p = 0; p < board.area; p++) {
      if (board.cells[p] !== EMPTY || board.isEyeLike(p, color) || !board.isLegal(p, color)) continue;
      var pv = 10, pw = 5, captures = false, saves = false, ns = board.nb[p];
      for (var i = 0; i < ns.length; i++) {
        var c = board.cells[ns[i]];
        if (c === opp && board.liberties(ns[i], 2) === 1) captures = true;
        if (c === color && board.liberties(ns[i], 2) === 1) saves = true;
      }
      var after = board.libertiesIfPlayed(p, color, 3);
      // Strong priors: random playouts badly undervalue captures and escapes.
      if (captures) { pv = 50; pw = 45; }
      else if (saves && after >= 2) { pv = 40; pw = 33; }
      else if (after === 1) { pv = 20; pw = 3; }
      if (near[p]) pw += 1;
      if (early) {
        var x = p % size, y = (p / size) | 0;
        var line = Math.min(x, y, size - 1 - x, size - 1 - y);
        if (line === 0) pw -= 2; else if (line === 2 || (line === 3 && size >= 13)) pw += 1;
      }
      if (pw < 0) pw = 0; if (pw > pv) pw = pv;
      list.push(new Node(p, node, color, pv, pw));
    }
    if ((this.allowPass && list.length < board.area / 4) || list.length === 0) list.push(new Node(PASS, node, color, 10, 3));
    node.children = list;
  };

  Mcts.prototype.select = function (node) {
    var ch = node.children, total = 0, i;
    for (i = 0; i < ch.length; i++) total += ch[i].visits;
    var logN = Math.log(Math.max(1, total)), best = ch[0], bestScore = -Infinity;
    for (i = 0; i < ch.length; i++) {
      var c = ch[i], s = c.wins / c.visits + 0.7 * Math.sqrt(logN / c.visits);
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
  var DIFFICULTIES = [
    { id: 'beginner', label: '入門', playouts: 400, millis: 600, randomness: 0.35 },
    { id: 'easy', label: '初級', playouts: 2000, millis: 1200, randomness: 0.12 },
    { id: 'medium', label: '中級', playouts: 12000, millis: 2500, randomness: 0 },
    { id: 'hard', label: '高級', playouts: 60000, millis: 6000, randomness: 0 },
  ];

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
    if (difficulty.randomness > 0 && rng.float() < difficulty.randomness) {
      var pool = [];
      for (p = 0; p < area; p++) if (p !== best && visits[p] >= bestV * 0.15) pool.push(p);
      if (pool.length) {
        var q = pool[rng.int(pool.length)];
        return { type: 'play', point: q, winRate: wins[q] / visits[q] };
      }
    }
    if (winRate < 0.06 && board.moveCount > area / 2 && playouts > 500) return { type: 'resign' };
    return { type: 'play', point: best, winRate: winRate };
  }

  var api = {
    EMPTY: EMPTY, BLACK: BLACK, WHITE: WHITE, PASS: PASS, opponent: opponent,
    Rng: Rng, Board: Board, Playout: Playout, Mcts: Mcts,
    estimateScore: estimateScore, decide: decide, DIFFICULTIES: DIFFICULTIES,
    judge: judge, handicapPoints: handicapPoints, hasUsefulMove: hasUsefulMove,
  };
  root.Go = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this);
