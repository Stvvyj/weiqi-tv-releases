/* Runs searches off the UI thread. One worker per CPU core (up to 4). */
importScripts('engine.js', 'tsumego.js');

self.onmessage = function (e) {
  var m = e.data, board = Go.Board.fromJSON(m.board), out;
  if (m.cmd === 'search') {
    var r = new Go.Mcts(m.komi, m.seed, m.allowPass).search(board, m.playouts, m.millis);
    out = { id: m.id, visits: r.visits, wins: r.wins, passVisits: r.passVisits, passWins: r.passWins, playouts: r.playouts };
    self.postMessage(out, [r.visits.buffer, r.wins.buffer]);
  } else if (m.cmd === 'tsumego') {
    self.postMessage(m.op === 'hint' ? { id: m.id, move: Tsumego.hint(m.spec, board) } : Tsumego.turn(m.spec, board));
  } else if (m.cmd === 'score') {
    var s = Go.estimateScore(board, m.komi, m.playouts, m.seed);
    self.postMessage({ id: m.id, score: s.score, black: s.black, white: s.white, owner: s.owner, dead: s.dead, prob: s.prob, winner: s.winner });
  }
};
