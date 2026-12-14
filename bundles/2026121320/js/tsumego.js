/*
 * Life-and-death / tactics solver for the 死活題 mode.
 *
 * A problem is a position with black to play and one goal:
 *   capture — black captures the white target stone
 *   escape  — black saves the black target stone (it reaches 3 liberties)
 *   kill    — black kills the white target group inside the region
 *   live    — black makes the black target group live inside the region
 *
 * The solver is an exact AND/OR search. The attacker (the side trying to
 * capture the target) wins once the target stone has been captured. In the
 * tactical goals the defender wins as soon as the target has 3 liberties; in
 * the life-and-death goals both sides only play inside the region, the
 * defender may pass and the attacker may not, so the defender wins when the
 * attacker cannot capture (this includes seki). Positions may not repeat.
 */
(function (root) {
  'use strict';
  var Go = root.Go || (typeof require === 'function' ? require('./engine.js') : null);
  var BLACK = Go.BLACK, WHITE = Go.WHITE, EMPTY = Go.EMPTY, PASS = Go.PASS;
  var ESCAPE_LIBS = 3, MAX_DEPTH = 60;

  // Zobrist keys (two 32-bit halves) for positions up to 19x19.
  var ZB = [], ZW = [], seed = 0x2545f491;
  function rnd() { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0; }
  for (var i = 0; i < 361 * 2; i++) { ZB.push(rnd()); ZW.push(rnd()); }

  /** problem: {size, stones: Uint8Array|Array, goal, target, region?: [points]} */
  function Problem(spec) {
    this.size = spec.size;
    this.goal = spec.goal;
    this.target = spec.target;
    this.region = spec.region || null;
    this.stones = spec.stones;
    // Optional: black must reach the goal within this many of its own moves.
    this.maxDepth = spec.moves ? 2 * (spec.moves - 1) : Infinity;
    this.tactical = spec.goal === 'capture' || spec.goal === 'escape';
    var targetColor = spec.stones[spec.target];
    this.defender = targetColor;
    this.attacker = Go.opponent(targetColor);
    if (this.region) {
      this.inRegion = new Uint8Array(spec.size * spec.size);
      for (var k = 0; k < this.region.length; k++) this.inRegion[this.region[k]] = 1;
    }
  }
  Problem.prototype.board = function () {
    var b = new Go.Board(this.size);
    for (var p = 0; p < b.area; p++) b.cells[p] = this.stones[p];
    b.toMove = BLACK;
    return b;
  };

  function Solver(problem) {
    this.pr = problem;
    this.tt = new Map();
    this.nodes = 0;
    this.limitHit = false;
    this.maxNodes = 4e6;
  }

  Solver.prototype.hash = function (b) {
    var h1 = 0, h2 = b.toMove === BLACK ? 0x9e3779b9 : 0, c = b.cells;
    for (var p = 0; p < b.area; p++) {
      if (c[p] === BLACK) { h1 ^= ZB[p]; h2 ^= ZB[p + 361]; } else if (c[p] === WHITE) { h1 ^= ZW[p]; h2 ^= ZW[p + 361]; }
    }
    return h1 + ':' + h2 + ':' + b.ko;
  };

  /** +1 attacker has won, -1 defender has won, 0 undecided (static checks only). */
  Solver.prototype.status = function (b) {
    var pr = this.pr;
    if (b.cells[pr.target] !== pr.defender) return 1;
    if (pr.tactical && b.liberties(pr.target, ESCAPE_LIBS) >= ESCAPE_LIBS) return -1;
    return 0;
  };

  function libsOf(b, p) {
    var out = [], seen = {};
    var g = b.groupOf(p);
    for (var i = 0; i < g.length; i++) {
      var ns = b.nb[g[i]];
      for (var j = 0; j < ns.length; j++) {
        var n = ns[j];
        if (b.cells[n] === EMPTY && !seen[n]) { seen[n] = 1; out.push(n); }
      }
    }
    return out;
  }

  /** Candidate moves for the side to move (without pass). */
  Solver.prototype.moves = function (b) {
    var pr = this.pr, color = b.toMove, list = [], seen = {}, i, j;
    function add(p) { if (!seen[p] && b.cells[p] === EMPTY && b.isLegal(p, color)) { seen[p] = 1; list.push(p); } }
    if (!pr.tactical) {
      for (i = 0; i < b.area; i++) if (pr.inRegion[i]) add(i);
      return this.order(b, list);
    }
    var libs = libsOf(b, pr.target), tg = b.groupOf(pr.target), adj = {}, enemy = Go.opponent(pr.defender);
    // The target is in atari and it is the attacker's turn: just take it.
    if (color === pr.attacker && libs.length === 1 && b.isLegal(libs[0], color)) return [libs[0]];
    libs.forEach(add);
    // Groups touching the target.
    for (i = 0; i < tg.length; i++) {
      var ns = b.nb[tg[i]];
      for (j = 0; j < ns.length; j++) if (b.cells[ns[j]] === enemy) adj[ns[j]] = 1;
    }
    var done = {};
    for (var a in adj) {
      a = +a;
      if (done[a]) continue;
      var g = b.groupOf(a);
      g.forEach(function (s) { done[s] = 1; });
      var gl = libsOf(b, a);
      if (gl.length <= (color === pr.defender ? 2 : 1)) gl.forEach(add);
    }
    if (color === pr.attacker && libs.length === 2) {
      // Second-order liberties (nets, hanging connections).
      for (i = 0; i < libs.length; i++) {
        var ln = b.nb[libs[i]];
        for (j = 0; j < ln.length; j++) add(ln[j]);
        var ld = b.dg[libs[i]];
        for (j = 0; j < ld.length; j++) add(ld[j]);
      }
    }
    return this.order(b, list);
  };

  /** Moves that take or give liberties to the target are tried first. */
  Solver.prototype.order = function (b, list) {
    var pr = this.pr, color = b.toMove, scored = [];
    for (var i = 0; i < list.length; i++) {
      var p = list[i], s = 0, ns = b.nb[p];
      for (var j = 0; j < ns.length; j++) {
        if (b.cells[ns[j]] === pr.defender) s += 2;
        if (b.cells[ns[j]] === EMPTY) s += 1;
      }
      var after = b.libertiesIfPlayed(p, color, 4);
      s += color === pr.defender ? after * 2 : (after <= 1 ? -6 : 0);
      scored.push([s, p]);
    }
    scored.sort(function (a, c) { return c[0] - a[0]; });
    return scored.map(function (x) { return x[1]; });
  };

  /** Does the attacker win from b (side to move = b.toMove)? */
  Solver.prototype.attackerWins = function (b, depth, path) {
    var st = this.status(b);
    if (st !== 0) return st > 0;
    var pr = this.pr;
    if (depth > pr.maxDepth) return pr.attacker !== BLACK; // black ran out of moves
    if (depth > MAX_DEPTH || this.nodes > this.maxNodes) { this.limitHit = true; return false; }
    this.nodes++;
    var h = this.hash(b);
    var key = pr.maxDepth < Infinity ? h + '@' + depth : h;
    var cached = this.tt.get(key);
    if (cached !== undefined) return cached;
    path[h] = 1;
    var attackerToMove = b.toMove === pr.attacker, moves = this.moves(b), result, hitBefore = this.limitHit, repeated = false;
    this.limitHit = false;
    if (!attackerToMove) moves.push(PASS);
    result = !attackerToMove; // attacker: OR (starts false); defender: AND (starts true)
    for (var i = 0; i < moves.length; i++) {
      var child = b.copy();
      child.play(moves[i]);
      var ck = this.hash(child);
      if (path[ck]) { repeated = true; continue; } // no repetition
      var w = this.attackerWins(child, depth + 1, path);
      if (attackerToMove && w) { result = true; break; }
      if (!attackerToMove && !w) { result = false; break; }
    }
    delete path[h];
    if (!this.limitHit && !repeated) this.tt.set(key, result);
    this.limitHit = this.limitHit || hitBefore;
    return result;
  };

  /** Result for black after black plays p from b (black to move). true = good for black. */
  Solver.prototype.blackWinsAfter = function (b, p) {
    var child = b.copy();
    if (!child.play(p)) return false;
    var aw = this.attackerWins(child, 1, {});
    return this.pr.attacker === BLACK ? aw : !aw;
  };

  /** Black's candidate moves from b and which of them win. */
  Solver.prototype.analyse = function (b) {
    var moves = this.moves(b), wins = [];
    for (var i = 0; i < moves.length; i++) if (this.blackWinsAfter(b, moves[i])) wins.push(moves[i]);
    return { moves: moves, wins: wins };
  };

  /**
   * White's reply in b (white to move). Plays a refutation if there is one;
   * otherwise the move that resists longest (largest proof).
   */
  Solver.prototype.reply = function (b) {
    var moves = this.moves(b), best = PASS, bestNodes = -1, pr = this.pr;
    var canPass = !pr.tactical || moves.length === 0;
    for (var i = 0; i < moves.length; i++) {
      var child = b.copy();
      child.play(moves[i], true);
      var before = this.nodes, aw = this.attackerWins(child, 2, {});
      var whiteWins = pr.attacker === WHITE ? aw : !aw;
      if (whiteWins) return { move: moves[i], refutes: true };
      var cost = this.nodes - before + (child.lastCaptured && child.lastCaptured.length ? 1e6 : 0);
      if (cost > bestNodes) { bestNodes = cost; best = moves[i]; }
    }
    if (canPass && best === PASS) return { move: PASS, refutes: false };
    return { move: best, refutes: false };
  };

  /**
   * Black's goal is reached for good: target captured / escaped, or (kill and
   * live) black would still win even if white got two moves in a row.
   */
  Solver.prototype.settled = function (b) {
    var pr = this.pr, st = this.status(b);
    if (st !== 0) return (st > 0) === (pr.attacker === BLACK);
    if (pr.tactical) return false;
    var first = this.moves(b).concat([PASS]);
    for (var i = 0; i < first.length; i++) {
      var c1 = b.copy();
      c1.play(first[i]);
      c1.toMove = WHITE; c1.ko = -1;
      var s1 = this.status(c1);
      if (s1 !== 0) { if ((s1 > 0) !== (pr.attacker === BLACK)) return false; continue; }
      var aw = this.attackerWins(c1, 1, {});
      if ((pr.attacker === BLACK) !== aw) return false;
    }
    return true;
  };

  /**
   * 雙活 (seki) for the live goal, board with white to move: white cannot
   * capture black, and neither side can play inside without putting its own
   * stones in atari. Black's group lives without two eyes.
   */
  Solver.prototype.seki = function (b) {
    var pr = this.pr, i, c;
    if (pr.goal !== 'live' || b.cells[pr.target] !== pr.defender) return false;
    var wm = this.moves(b);
    for (i = 0; i < wm.length; i++) {
      c = b.copy();
      if (!c.play(wm[i])) continue;
      if (c.cells[pr.target] !== pr.defender) return false;
      if (c.liberties(wm[i], 2) >= 2) return false;
    }
    var bb = b.copy();
    bb.setToMove(BLACK);
    var bm = this.moves(bb);
    for (i = 0; i < bm.length; i++) {
      c = bb.copy();
      if (!c.play(bm[i], true)) continue;
      if (c.lastCaptured && c.lastCaptured.length) return false;
      if (c.liberties(bm[i], 2) >= 2) return false;
    }
    return !this.attackerWins(b, 1, {});
  };

  /**
   * After black's move (board: white to move). Returns
   *   {result: 'solved'}                       goal reached for good
   *   {result: 'wrong', reply}                 white refutes (reply = point or PASS)
   *   {result: 'continue', reply}              still right, white resists
   * spec.left: black moves still allowed (null = no limit).
   */
  // Problem.maxDepth counts from black's first move; after black has moved,
  // the remaining allowance is one more move in that count.
  function withLeft(spec, after) {
    var m = spec.left === null || spec.left === undefined ? 0 : spec.left + (after ? 1 : 0);
    return { size: spec.size, stones: spec.stones, goal: spec.goal, target: spec.target, region: spec.region, moves: m };
  }
  // Answers must come back quickly on a TV: searches have a node budget. When
  // a search runs out, black gets the benefit of the doubt.
  var BUDGET = 25000;
  function turn(spec, board) {
    if (spec.goal === 'connect' || spec.goal === 'cut') return connTurn(spec, board);
    var pr = new Problem(withLeft(spec, true)), s = new Solver(pr);
    s.maxNodes = BUDGET;
    if (s.settled(board) && !s.limitHit) return { result: 'solved' };
    s.nodes = 0; s.limitHit = false;
    if (pr.goal === 'live' && s.seki(board) && !s.limitHit) return { result: 'solved', seki: true };
    s.nodes = 0; s.limitHit = false;
    if (spec.left === 0) return { result: 'wrong', reply: s.reply(board).move };
    var aw = s.attackerWins(board, 1, {}), unsure = s.limitHit, blackWins = (pr.attacker === BLACK ? aw : !aw) || unsure;
    s.nodes = 0; s.limitHit = false;
    var r = s.reply(board);
    return { result: blackWins ? 'continue' : 'wrong', reply: r.move };
  }
  /** A correct move for black (board: black to move), or PASS if none is found. */
  function hint(spec, board) {
    if (spec.goal === 'connect' || spec.goal === 'cut') return connHint(spec, board);
    var pr = new Problem(withLeft(spec, false)), s = new Solver(pr), moves = s.moves(board), maybe = PASS;
    for (var i = 0, used = 0; i < moves.length && used < 2 * BUDGET; i++) {
      used += s.nodes; s.nodes = 0; s.limitHit = false; s.maxNodes = BUDGET;
      if (s.blackWinsAfter(board, moves[i])) return moves[i];
      if (s.limitHit && maybe === PASS) maybe = moves[i];
    }
    return maybe;
  }

  // ------------------------------------------------------------------
  // Connection problems (連接和切斷). spec.target and spec.target2 are two
  // stones of the same colour.
  //   connect: black's stones; black must join them into one group within
  //            spec.left black moves, white trying to stop it.
  //   cut:     white's stones; after black's move white must not be able to
  //            join them within spec.horizon white moves.
  // Only points near the two groups are tried, so the search stays tiny.
  function joined(b, a, c, color) {
    if (b.cells[a] !== color || b.cells[c] !== color) return false;
    return b.groupOf(a).indexOf(c) >= 0;
  }
  function nearMoves(b, spec) {
    var out = [], seen = {}, color = b.cells[spec.target] || Go.opponent(b.toMove);
    var groups = [];
    [spec.target, spec.target2].forEach(function (t) { if (b.cells[t] !== EMPTY) groups = groups.concat(b.groupOf(t)); });
    for (var p = 0; p < b.area; p++) {
      if (b.cells[p] !== EMPTY || seen[p]) continue;
      var x = p % b.size, y = (p / b.size) | 0, near = false;
      for (var i = 0; i < groups.length && !near; i++) {
        var g = groups[i];
        if (Math.abs((g % b.size) - x) + Math.abs(((g / b.size) | 0) - y) <= 2) near = true;
      }
      if (near && b.isLegal(p)) { seen[p] = 1; out.push(p); }
    }
    // Points touching both groups first.
    out.sort(function (a, c) { return touch(b, c, groups) - touch(b, a, groups); });
    return out;
    function touch(bd, q, gs) { var n = 0; bd.nb[q].forEach(function (r) { if (gs.indexOf(r) >= 0) n++; }); return n; }
  }
  /** connect: can black (to move) join the targets within left moves? */
  function canConnect(b, spec, left) {
    if (left <= 0) return false;
    var ms = nearMoves(b, spec);
    for (var i = 0; i < ms.length; i++) {
      var c = b.copy();
      c.play(ms[i]);
      if (joined(c, spec.target, spec.target2, BLACK)) return true;
      if (left > 1 && !whiteStops(c, spec, left - 1)) return true;
    }
    return false;
  }
  /** connect, white to move: can white stop black (left moves) for good? */
  function whiteStops(b, spec, left) {
    var ms = nearMoves(b, spec).concat([PASS]);
    for (var i = 0; i < ms.length; i++) {
      var c = b.copy();
      c.play(ms[i]);
      if (c.cells[spec.target] !== BLACK || c.cells[spec.target2] !== BLACK) return true;
      if (!canConnect(c, spec, left)) return true;
    }
    return false;
  }
  function whiteStopMove(b, spec, left) {
    var ms = nearMoves(b, spec);
    for (var i = 0; i < ms.length; i++) {
      var c = b.copy();
      c.play(ms[i]);
      if (c.cells[spec.target] !== BLACK || c.cells[spec.target2] !== BLACK || !canConnect(c, spec, left)) return ms[i];
    }
    return ms.length ? ms[0] : PASS;
  }
  /** cut, white to move: can white join its targets within h moves? Returns the move or -2. */
  function whiteJoins(b, spec, h) {
    if (h <= 0) return -2;
    var ms = nearMoves(b, spec);
    for (var i = 0; i < ms.length; i++) {
      var c = b.copy();
      c.play(ms[i]);
      if (joined(c, spec.target, spec.target2, WHITE)) return ms[i];
      if (c.cells[spec.target] !== WHITE || c.cells[spec.target2] !== WHITE) continue;
      if (h > 1) {
        var bms = nearMoves(c, spec).concat([PASS]), all = true;
        for (var j = 0; j < bms.length && all; j++) {
          var d = c.copy();
          d.play(bms[j]);
          if (d.cells[spec.target] !== WHITE || d.cells[spec.target2] !== WHITE || whiteJoins(d, spec, h - 1) === -2) all = false;
        }
        if (all) return ms[i];
      }
    }
    return -2;
  }
  function connTurn(spec, board) {
    if (spec.goal === 'cut') {
      var w = whiteJoins(board, spec, spec.horizon || 2);
      return w === -2 ? { result: 'solved' } : { result: 'wrong', reply: w };
    }
    if (joined(board, spec.target, spec.target2, BLACK)) return { result: 'solved' };
    var left = spec.left === null || spec.left === undefined ? 3 : spec.left;
    var stop = whiteStops(board, spec, left);
    return { result: stop ? 'wrong' : 'continue', reply: whiteStopMove(board, spec, left) };
  }
  function connHint(spec, board) {
    var ms = nearMoves(board, spec);
    for (var i = 0; i < ms.length; i++) {
      var c = board.copy();
      c.play(ms[i]);
      if (spec.goal === 'cut' ? whiteJoins(c, spec, spec.horizon || 2) === -2
        : joined(c, spec.target, spec.target2, BLACK) || (spec.left > 1 && !whiteStops(c, spec, spec.left - 1))) return ms[i];
    }
    return PASS;
  }
  /** Correct first moves of a connection problem (for the build tool). */
  function connWins(spec, board) {
    var ms = nearMoves(board, spec), wins = [];
    for (var i = 0; i < ms.length; i++) {
      var c = board.copy();
      c.play(ms[i]);
      var ok = spec.goal === 'cut' ? whiteJoins(c, spec, spec.horizon || 2) === -2
        : joined(c, spec.target, spec.target2, BLACK) || (spec.left > 1 && !whiteStops(c, spec, spec.left - 1));
      if (ok) wins.push(ms[i]);
    }
    return { moves: ms, wins: wins };
  }

  var api = { Problem: Problem, Solver: Solver, ESCAPE_LIBS: ESCAPE_LIBS, turn: turn, hint: hint, connWins: connWins, _conn: { whiteStops: whiteStops, whiteJoins: whiteJoins } };
  root.Tsumego = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this);
