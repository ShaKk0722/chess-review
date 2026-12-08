// Xếp loại nước đi theo kiểu Brilliant / Great / Best / ... / Blunder.
// Công thức của chess.com không công khai: đây là mô phỏng dựa trên mức tụt "tỉ lệ thắng" (win%).

import { Chess } from './chess.js';
import { OPENINGS } from './openings.js';

export const MATE = 100000;

export const CLASSES = {
  brilliant:  { label: 'Brilliant',  vi: 'Thiên tài',          symbol: '!!', color: '#1fb5a5' },
  great:      { label: 'Great',      vi: 'Rất hay',            symbol: '!',  color: '#4f8fd6' },
  best:       { label: 'Best',       vi: 'Tốt nhất',           symbol: '★',  color: '#6aaa3a' },
  excellent:  { label: 'Excellent',  vi: 'Xuất sắc',           symbol: '✓',  color: '#8cbf4f' },
  good:       { label: 'Good',       vi: 'Tốt',                symbol: '✓',  color: '#8f9f86' },
  book:       { label: 'Book',       vi: 'Lý thuyết',          symbol: '≡',  color: '#a88865' },
  forced:     { label: 'Forced',     vi: 'Bắt buộc',           symbol: '→',  color: '#8a8a8a' },
  inaccuracy: { label: 'Inaccuracy', vi: 'Thiếu chính xác',    symbol: '?!', color: '#e3b23c' },
  mistake:    { label: 'Mistake',    vi: 'Sai lầm',            symbol: '?',  color: '#e7862c' },
  miss:       { label: 'Miss',       vi: 'Bỏ lỡ',              symbol: '✕',  color: '#e0645a' },
  blunder:    { label: 'Blunder',    vi: 'Sai lầm nghiêm trọng', symbol: '??', color: '#d3302a' },
};

export const SUMMARY_ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];

// ---------- Điểm số ----------

/** score {cp}|{mate} (góc nhìn bên tới lượt) -> số centipawn tương đương, chiếu hết = ±MATE */
export function scoreToCp(score) {
  if (score.mate !== undefined) {
    if (score.mate === 0) return -MATE; // bên tới lượt đã bị chiếu hết
    return score.mate > 0 ? MATE - score.mate * 100 : -MATE - score.mate * 100;
  }
  return score.cp;
}

export const isMateCp = (cp) => Math.abs(cp) > MATE / 2;

/** Tỉ lệ thắng 0..100 (công thức Lichess) */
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

// ---------- Vật chất / phát hiện thí quân ----------

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

function materialFor(chess, color) {
  let s = 0;
  for (const row of chess.board()) for (const sq of row) {
    if (sq) s += sq.color === color ? VAL[sq.type] : -VAL[sq.type];
  }
  return s;
}

/** Tìm kiếm chỉ các nước ăn quân (quiescence) để xem vật chất thực sự sau các pha đổi quân. */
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

/** Số điểm vật chất mà bên đi thực sự bỏ ra sau nước đi (≥2 nghĩa là thí ít nhất một quân nhẹ / đổi chất). */
export function sacrificeAmount(fenBefore, fenAfter) {
  const before = new Chess(fenBefore);
  const mover = before.turn();
  const now = materialFor(before, mover);
  const after = new Chess(fenAfter);
  const oppBest = qsearch(after, -999, 999, 8, { n: 4000 });
  const moverAfter = -oppBest;
  return now - moverAfter;
}

// ---------- Khai cuộc ----------

const epd = (fen) => fen.split(' ').slice(0, 4).join(' ');

export function openingInfo(fen) {
  const k = epd(fen);
  return k in OPENINGS ? OPENINGS[k] : null;
}

// ---------- Độ chính xác ----------

export function moveAccuracy(loss) {
  return Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss) - 3.1669));
}

export function gameAccuracy(accs) {
  if (!accs.length) return null;
  const mean = accs.reduce((a, b) => a + b, 0) / accs.length;
  const harm = accs.length / accs.reduce((a, b) => a + 1 / Math.max(1, b), 0);
  return (mean + harm) / 2;
}

// ---------- Xếp loại ----------

/**
 * game: { moves: [chess.js Move (có before/after)], fens: [fen0..fenN] }
 * evals: evals[i] = { lines, cp } của fens[i] (cp theo góc nhìn bên tới lượt) hoặc undefined nếu chưa phân tích.
 * prevResults: kết quả đã tính trước đó (tái sử dụng).
 * Trả về mảng results[i] cho nước i (đi từ fens[i] -> fens[i+1]).
 */
export function classifyGame(game, evals, prevResults = []) {
  const results = [];
  let inBook = true;
  let opening = null;
  for (let i = 0; i < game.moves.length; i++) {
    const m = game.moves[i];
    const name = openingInfo(game.fens[i + 1]);
    if (inBook && name !== null) {
      if (name) opening = name;
    } else inBook = false;

    if (prevResults[i]) { results.push(prevResults[i]); continue; }
    const eb = evals[i], ea = evals[i + 1];
    if (!eb || !ea) break;
    results.push(classifyMove(game, i, eb, ea, results[i - 1], inBook && name !== null));
  }
  return { results, opening };
}

function classifyMove(game, i, eb, ea, prev, isBook) {
  const m = game.moves[i];
  const uci = m.from + m.to + (m.promotion || '');
  const legal = new Chess(game.fens[i]).moves().length;

  const bestLine = eb.lines[0];
  const bestCp = eb.cp;
  const afterCp = -ea.cp; // góc nhìn bên vừa đi
  const wBest = winPercent(bestCp);
  const wAfterRaw = winPercent(afterCp);

  // Nếu nước đi nằm trong các dòng MultiPV thì so sánh trong cùng một lần tìm kiếm (ổn định hơn)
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

  // Brilliant: tốt nhất / gần tốt nhất + thí quân + thế cờ sau đó vẫn tốt + chưa phải thắng dễ dàng
  if (loss <= 2) {
    const second = eb.lines[1] ? winPercent(scoreToCp(eb.lines[1].score)) : 0;
    const alreadyWinningAnyway = second >= 95;
    if (wAfter >= 50 && !alreadyWinningAnyway && wBest < 99.5) {
      const sac = sacrificeAmount(game.fens[i], game.fens[i + 1]);
      if (sac >= 2) return { ...r, cls: 'brilliant', sacrifice: sac };
    }
  }

  if (idx === 0) {
    // Great: gần như là nước duy nhất (nước tốt thứ 2 kém hẳn). Bỏ qua nước ăn lại quân hiển nhiên.
    const prevMove = game.moves[i - 1];
    const isRecapture = m.captured && prevMove && prevMove.captured && prevMove.to === m.to;
    const isMateNow = m.san.endsWith('#');
    if (eb.lines.length >= 2 && !isRecapture && !isMateNow) {
      const w2 = winPercent(scoreToCp(eb.lines[1].score));
      const gap = wBest - w2;
      if (gap >= 12 && w2 < 90 && wBest >= 25) return { ...r, cls: 'great', gap };
    }
    return { ...r, cls: 'best' };
  }

  // Miss: đối thủ vừa sai (tụt ≥10%) mà mình không tận dụng được
  if (prev && prev.loss >= 10 && loss >= 10) {
    const myWBeforeOppError = 100 - prev.wBest; // win% của mình trước nước sai của đối thủ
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

/** Chuẩn hóa kết quả engine: thế cờ kết thúc (chiếu hết / hòa) không cần engine. */
export function terminalEval(fen) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { lines: [], cp: -MATE };
  if (c.isDraw() || c.isStalemate()) return { lines: [], cp: 0 };
  return null;
}

export function makeEval(lines) {
  return { lines, cp: lines.length ? scoreToCp(lines[0].score) : 0 };
}
