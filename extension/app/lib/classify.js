// Move classification in the style of Brilliant / Great / Best / ... / Blunder.
// chess.com's exact formula is not public: this approximates it from the drop in win probability (win%).

import { Chess } from './chess.js';
import { OPENINGS } from './openings.js';

export const MATE = 100000;

export const CLASSES = {
  brilliant:  { label: 'Brilliant', symbol: '!!', color: '#1fb5a5' },
  great:      { label: 'Great', symbol: '!',  color: '#4f8fd6' },
  best:       { label: 'Best', symbol: '★',  color: '#6aaa3a' },
  excellent:  { label: 'Excellent', symbol: '✓',  color: '#8cbf4f' },
  good:       { label: 'Good', symbol: '✓',  color: '#8f9f86' },
  book:       { label: 'Book', symbol: '≡',  color: '#a88865' },
  forced:     { label: 'Forced', symbol: '→',  color: '#8a8a8a' },
  inaccuracy: { label: 'Inaccuracy', symbol: '?!', color: '#e3b23c' },
  mistake:    { label: 'Mistake', symbol: '?',  color: '#e7862c' },
  miss:       { label: 'Miss', symbol: '✕',  color: '#e0645a' },
  blunder:    { label: 'Blunder', symbol: '??', color: '#d3302a' },
};

/** PGN annotation glyphs (NAGs) for export */
export const NAG = { brilliant: '$3', great: '$1', inaccuracy: '$6', mistake: '$2', miss: '$2', blunder: '$4' };

export const SUMMARY_ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];

// ---------- Scores ----------

/** score {cp}|{mate} (side-to-move POV) -> equivalent centipawns, mate = ±MATE */
export function scoreToCp(score) {
  if (score.mate !== undefined) {
    if (score.mate === 0) return -MATE; // side to move is checkmated
    return score.mate > 0 ? MATE - score.mate * 100 : -MATE - score.mate * 100;
  }
  return score.cp;
}

export const isMateCp = (cp) => Math.abs(cp) > MATE / 2;

/** Win probability 0..100 (Lichess formula) */
export function winPercent(cp) {
  if (isMateCp(cp)) return cp > 0 ? 100 : 0;
  const c = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

export function formatEval(cpWhite) {
  if (isMateCp(cpWhite)) {
    const n = Math.round((MATE - Math.abs(cpWhite)) / 100);
    if (n === 0) return cpWhite > 0 ? '1-0' : '0-1';
    return (cpWhite > 0 ? 'M' : '-M') + n;
  }
  const v = cpWhite / 100;
  return (v > 0 ? '+' : '') + v.toFixed(2);
}

// ---------- Material / sacrifice detection ----------

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

function materialFor(chess, color) {
  let s = 0;
  for (const row of chess.board()) for (const sq of row) {
    if (sq) s += sq.color === color ? VAL[sq.type] : -VAL[sq.type];
  }
  return s;
}

/** Capture-only (quiescence) search to find the real material balance after exchanges. */
function qsearch(chess, alpha, beta, depth, budget) {
  const stand = materialFor(chess, chess.turn());
  if (depth === 0 || budget.n-- <= 0) return stand;
  if (stand >= beta) return stand;
  if (stand > alpha) alpha = stand;
  const caps = chess.moves({ verbose: true }).filter((m) => m.captured || m.promotion);
  caps.sort((a, b) => (VAL[b.captured] || 0) - (VAL[a.captured] || 0) || VAL[a.piece] - VAL[b.piece]);
  for (const m of caps) {
    chess.move(m);
    const s = -qsearch(chess, -beta, -alpha, depth - 1, budget);
    chess.undo();
    if (s >= beta) return s;
    if (s > alpha) alpha = s;
  }
  return alpha;
}

/** Material the mover actually gives up with this move (≥2 means at least a minor piece / the exchange). */
export function sacrificeAmount(fenBefore, fenAfter) {
  const before = new Chess(fenBefore);
  const mover = before.turn();
  const now = materialFor(before, mover);
  const after = new Chess(fenAfter);
  const oppBest = qsearch(after, -999, 999, 8, { n: 4000 });
  const moverAfter = -oppBest;
  return now - moverAfter;
}

// ---------- Openings ----------

const epd = (fen) => fen.split(' ').slice(0, 4).join(' ');

export function openingInfo(fen) {
  const k = epd(fen);
  return k in OPENINGS ? OPENINGS[k] : null;
}

// ---------- Accuracy ----------

export function moveAccuracy(loss) {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
}

export function gameAccuracy(accs) {
  if (!accs.length) return null;
  const mean = accs.reduce((a, b) => a + b, 0) / accs.length;
  const harm = accs.length / accs.reduce((a, b) => a + 1 / Math.max(1, b), 0);
  return (mean + harm) / 2;
}

// ---------- Classification ----------

/**
 * Classify a whole game given as arrays (used by tests).
 * game: { moves: [chess.js Move], fens: [fen0..fenN] }; evals[i] = { lines, cp } for fens[i] (side-to-move POV).
 * Returns results[i] for move i (from fens[i] -> fens[i+1]).
 */
export function classifyGame(game, evals, prevResults = []) {
  const results = [];
  let inBook = true;
  let opening = null;
  for (let i = 0; i < game.moves.length; i++) {
    const name = openingInfo(game.fens[i + 1]);
    if (inBook && name !== null) {
      if (name) opening = name;
    } else inBook = false;

    if (prevResults[i]) { results.push(prevResults[i]); continue; }
    const eb = evals[i], ea = evals[i + 1];
    if (!eb || !ea) break;
    results.push(classifyMove({
      fenBefore: game.fens[i], fenAfter: game.fens[i + 1], move: game.moves[i],
      prevMove: game.moves[i - 1], prevResult: results[i - 1], isBook: inBook && name !== null, eb, ea,
    }));
  }
  return { results, opening };
}

/**
 * Classify one move.
 * eb / ea: engine evals of the position before / after the move ({ lines, cp }, side-to-move POV).
 * prevMove / prevResult: the previous move and its classification (for "recapture" and "miss").
 */
export function classifyMove({ fenBefore, fenAfter, move: m, prevMove, prevResult: prev, isBook, eb, ea }) {
  const uci = m.from + m.to + (m.promotion || '');
  const legal = new Chess(fenBefore).moves().length;

  const bestLine = eb.lines[0];
  const bestCp = eb.cp;
  const afterCp = -ea.cp; // mover's POV
  const wBest = winPercent(bestCp);
  const wAfterRaw = winPercent(afterCp);

  // If the move is one of the MultiPV lines, compare within the same search (more stable)
  const idx = eb.lines.findIndex((l) => l.move === uci);
  let loss;
  if (idx === 0) loss = 0;
  else if (idx > 0) loss = Math.max(0, wBest - winPercent(scoreToCp(eb.lines[idx].score)));
  else loss = Math.max(0, wBest - wAfterRaw);
  const wAfter = wBest - loss;

  const r = {
    uci, san: m.san, color: m.color, loss, wBest, wAfter,
    accuracy: moveAccuracy(loss),
    bestMove: bestLine ? bestLine.move : null,
    isBest: idx === 0,
  };

  if (legal === 1) return { ...r, cls: 'forced', accuracy: 100 };
  if (isBook) return { ...r, cls: 'book', accuracy: 100 };

  // Brilliant: best / near-best + a sacrifice + still good afterwards + not already trivially winning
  if (loss <= 2) {
    const second = eb.lines[1] ? winPercent(scoreToCp(eb.lines[1].score)) : 0;
    const alreadyWinningAnyway = second >= 95;
    if (wAfter >= 50 && !alreadyWinningAnyway && wBest < 99.5) {
      const sac = sacrificeAmount(fenBefore, fenAfter);
      if (sac >= 2) return { ...r, cls: 'brilliant', sacrifice: sac };
    }
  }

  if (idx === 0) {
    // Great: essentially the only good move (second-best is much worse). Obvious recaptures are excluded.
    const isRecapture = m.captured && prevMove && prevMove.captured && prevMove.to === m.to;
    const isMateNow = m.san.endsWith('#');
    if (eb.lines.length >= 2 && !isRecapture && !isMateNow) {
      const w2 = winPercent(scoreToCp(eb.lines[1].score));
      const gap = wBest - w2;
      if (gap >= 12 && w2 < 90 && wBest >= 25) return { ...r, cls: 'great', gap };
    }
    return { ...r, cls: 'best' };
  }

  // Miss: the opponent just erred (dropped ≥10%) and this move failed to punish it
  if (prev && prev.loss >= 10 && loss >= 10) {
    const myWBeforeOppError = 100 - prev.wBest; // our win% before the opponent's error
    if (wAfter >= myWBeforeOppError - 5) return { ...r, cls: 'miss' };
  }

  let cls;
  if (loss <= 2) cls = 'excellent';
  else if (loss <= 5) cls = 'good';
  else if (loss <= 10) cls = 'inaccuracy';
  else if (loss <= 20) cls = 'mistake';
  else cls = 'blunder';
  return { ...r, cls };
}

/** Terminal positions (checkmate / draw) don't need the engine. */
export function terminalEval(fen) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { lines: [], cp: -MATE };
  if (c.isDraw() || c.isStalemate()) return { lines: [], cp: 0 };
  return null;
}

export function makeEval(lines) {
  return { lines, cp: lines.length ? scoreToCp(lines[0].score) : 0 };
}
