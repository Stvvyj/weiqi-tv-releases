/* Pool of Web Workers running MCTS in parallel (root parallelisation). */
(function (root) {
  'use strict';

  function AiPool(komi) {
    this.komi = komi;
    this.allowPass = true;
    this.n = Math.max(1, Math.min(4, (root.navigator && navigator.hardwareConcurrency) || 2));
    this.gen = 0;
    this.workers = [];
    this.spawn();
  }

  AiPool.prototype.spawn = function () {
    this.workers = [];
    if (typeof Worker === 'undefined') return;
    for (var i = 0; i < this.n; i++) {
      try { this.workers.push(new Worker('js/ai-worker.js')); } catch (e) { this.workers = []; return; }
    }
  };

  /** Stops whatever is running (undo / leave game). Workers are recreated. */
  AiPool.prototype.cancel = function () {
    this.gen++;
    this.workers.forEach(function (w) { w.terminate(); });
    this.spawn();
  };

  AiPool.prototype._run = function (workers, msgs) {
    var gen = this.gen, self = this;
    return new Promise(function (resolve, reject) {
      if (!workers.length) {
        // No worker support: compute on this thread (UI pauses while thinking).
        setTimeout(function () {
          resolve(msgs.map(function (m) {
            var b = Go.Board.fromJSON(m.board);
            if (m.cmd === 'search') return new Go.Mcts(m.komi, m.seed, m.allowPass).search(b, m.playouts, m.millis);
            if (m.cmd === 'tsumego') return m.op === 'hint' ? { move: Tsumego.hint(m.spec, b) } : Tsumego.turn(m.spec, b);
            return Go.estimateScore(b, m.komi, m.playouts, m.seed);
          }));
        }, 30);
        return;
      }
      var results = [], left = workers.length;
      workers.forEach(function (w, i) {
        w.onmessage = function (e) {
          if (gen !== self.gen) return;
          results[i] = e.data;
          if (--left === 0) resolve(results);
        };
        w.onerror = function (err) { if (gen === self.gen) reject(err); };
        w.postMessage(msgs[i]);
      });
    }).then(function (r) {
      if (gen !== self.gen) throw new Error('cancelled');
      return r;
    });
  };

  AiPool.prototype._searchMsgs = function (board, playouts, millis) {
    var n = Math.max(1, this.workers.length), json = board.toJSON(), msgs = [];
    for (var i = 0; i < n; i++) {
      msgs.push({ cmd: 'search', board: json, komi: this.komi, allowPass: this.allowPass, playouts: Math.ceil(playouts / n), millis: millis, seed: (Math.random() * 4294967295) >>> 0 });
    }
    return msgs;
  };

  /** Resolves to {type:'play', point, winRate} | {type:'pass'} | {type:'resign'}. */
  AiPool.prototype.decide = function (board, difficulty, opponentPassed) {
    var self = this;
    var first = Promise.resolve(null);
    if (opponentPassed && board.moveCount > 0 && this.allowPass) {
      first = this.score(board, 150).then(function (est) {
        var lead = board.toMove === Go.BLACK ? est.score : -est.score;
        return lead > 0 ? { type: 'pass' } : null;
      });
    }
    return first.then(function (d) {
      if (d) return d;
      return self._run(self.workers, self._searchMsgs(board, difficulty.playouts, difficulty.millis))
        .then(function (rs) { return Go.decide(board, rs, difficulty, null, self.allowPass); });
    });
  };

  AiPool.prototype.hint = function (board) {
    var self = this;
    return this._run(this.workers, this._searchMsgs(board, 8000, 1500)).then(function (rs) {
      var d = Go.decide(board, rs, { randomness: 0 }, null, self.allowPass);
      return d.type === 'play' ? d.point : Go.PASS;
    });
  };

  /** Searches a position; returns the best point and the winning rate for the side to move. */
  AiPool.prototype.analyse = function (board, playouts, millis) {
    return this._run(this.workers, this._searchMsgs(board, playouts, millis)).then(function (rs) {
      var area = board.area, best = Go.PASS, bestV = 0, wins = 0, i, p;
      for (p = 0; p < area; p++) {
        var v = 0, w = 0;
        for (i = 0; i < rs.length; i++) { v += rs[i].visits[p]; w += rs[i].wins[p]; }
        if (v > bestV) { bestV = v; best = p; wins = w; }
      }
      return { point: best, winRate: bestV ? wins / bestV : 0.5 };
    });
  };
  AiPool.prototype.score = function (board, playouts) {
    var ws = this.workers.length ? [this.workers[0]] : [];
    var msg = { cmd: 'score', board: board.toJSON(), komi: this.komi, playouts: playouts || 400, seed: (Math.random() * 1e9) >>> 0 };
    return this._run(ws, [msg]).then(function (r) { return r[0]; });
  };

  /** Life-and-death solver on one worker. op: 'turn' (after black's move) or 'hint'. */
  AiPool.prototype.tsumego = function (op, spec, board) {
    var ws = this.workers.length ? [this.workers[0]] : [];
    return this._run(ws, [{ cmd: 'tsumego', op: op, spec: spec, board: board.toJSON() }]).then(function (r) { return r[0]; });
  };

  root.AiPool = AiPool;
})(typeof self !== 'undefined' ? self : this);
