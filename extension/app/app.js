import { Chess } from './lib/chess.js';
import { Engine, workerTransport } from './lib/engine.js';
import * as C from './lib/classify.js';
import { Board } from './lib/board.js';
import { fetchGameByUrl, fetchRecentGames, parseGameUrl } from './lib/chesscom.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const DESC = {
  brilliant: 'A brilliant sacrifice! The best (or nearly best) move even though it gives up material — taking it backfires.',
  great: 'A great move — essentially the only one that keeps the position.',
  best: 'The engine\'s top move.',
  excellent: 'Almost as good as the best move.',
  good: 'A decent move, but there was something better.',
  book: 'A known opening (theory) move.',
  forced: 'The only legal move.',
  inaccuracy: 'Not precise — gives away part of the advantage.',
  mistake: 'A mistake — gives away a significant part of the advantage.',
  miss: 'A missed chance: the opponent just erred, but this move doesn\'t punish it.',
  blunder: 'A blunder — it changes the outcome of the game.',
};

const state = {
  game: null,      // { moves, fens, headers }
  evals: [],
  results: [],
  opening: null,
  ply: 0,
  gen: 0,
  orientation: 'w',
  hoverLine: null,
  analyzing: false,
};

let engine = null;
const getEngine = () => (engine ??= new Engine(workerTransport('stockfish/stockfish-19-lite-single.js')));
const board = new Board($('#board'));

// ---------- Helpers ----------

function showError(msg) {
  const e = $('#error');
  e.textContent = msg || '';
  e.hidden = !msg;
}

const savedUser = () => localStorage.getItem('username') || '';
const depth = () => Number($('#depth').value);

function uciToSan(fen, uci) {
  try {
    const c = new Chess(fen);
    return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch { return uci; }
}

function pvToSan(fen, pv, max = 10) {
  const c = new Chess(fen);
  const out = [];
  let moveNo = Number(fen.split(' ')[5]);
  let turn = fen.split(' ')[1];
  for (const uci of pv.slice(0, max)) {
    let m;
    try { m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { break; }
    if (turn === 'w') out.push(`${moveNo}. ${m.san}`);
    else out.push(out.length ? m.san : `${moveNo}... ${m.san}`);
    if (turn === 'b') moveNo++;
    turn = turn === 'w' ? 'b' : 'w';
  }
  return out;
}

/** cp (side-to-move POV at fen) -> White's POV */
const whiteCp = (fen, cp) => (fen.split(' ')[1] === 'w' ? cp : -cp);

const iconHtml = (cls, big = false) => {
  const k = C.CLASSES[cls];
  return `<span class="icon${big ? ' big' : ''}" style="background:${k.color}" title="${k.label}">${k.symbol}</span>`;
};

// ---------- Loading games ----------

async function loadFromQuery(q) {
  q = q.trim();
  if (!q) return;
  showError('');
  if (parseGameUrl(q)) return loadFromUrl(q);
  if (/^[A-Za-z0-9_-]{3,25}$/.test(q)) {
    localStorage.setItem('username', q);
    showHome();
    return loadRecent(q);
  }
  if (q.includes('1.')) return loadPgn(q);
  showError('Not recognized: enter a username or a chess.com game link, or paste a PGN in the box below.');
}

async function loadFromUrl(url) {
  setProgress(0, 'Fetching the game from chess.com…');
  showReviewShell();
  try {
    const g = await fetchGameByUrl(url, savedUser());
    loadPgn(g.pgn, g);
  } catch (e) {
    showHome();
    showError(e.message);
  }
}

async function loadRecent(username) {
  const box = $('#recent');
  $('#recentHint').textContent = `Loading ${username}'s games…`;
  box.replaceChildren();
  try {
    const games = await fetchRecentGames(username, 50);
    $('#recentHint').textContent = games.length ? `${username}'s recent games — click one to analyze:` : 'No games found.';
    for (const g of games) {
      const me = g.white.username.toLowerCase() === username.toLowerCase() ? 'white' : 'black';
      const opp = me === 'white' ? g.black : g.white;
      const r = g[me].result;
      const res = r === 'win' ? 'win' : ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'].includes(r) ? 'draw' : 'loss';
      const row = document.createElement('div');
      row.className = 'game-row';
      row.innerHTML = `
        <span class="muted small">${new Date(g.end_time * 1000).toLocaleDateString()}</span>
        <span>${me === 'white' ? '⚪' : '⚫'} vs <b>${esc(opp.username)}</b> <span class="muted">(${opp.rating})</span></span>
        <span class="res ${res}">${res === 'win' ? 'Won' : res === 'loss' ? 'Lost' : 'Draw'}</span>
        <span class="muted small">${esc(g.time_class)}</span>`;
      row.addEventListener('click', () => {
        history.pushState(null, '', '?url=' + encodeURIComponent(g.url));
        showReviewShell();
        loadPgn(g.pgn, g);
      });
      box.append(row);
    }
  } catch (e) {
    $('#recentHint').textContent = '';
    showError(`Could not load games for "${username}": ${e.message}`);
  }
}

function loadPgn(pgn, apiGame = null) {
  showError('');
  const c = new Chess();
  try { c.loadPgn(pgn); } catch (e) { showHome(); return showError('Invalid PGN: ' + e.message); }
  const headers = c.getHeaders();
  if (headers.Result === '*') { showHome(); return showError('This game is not finished — only finished games can be analyzed.'); }
  const moves = c.history({ verbose: true });
  if (!moves.length) { showHome(); return showError('The game has no moves.'); }

  state.game = { moves, fens: [moves[0].before, ...moves.map((m) => m.after)], headers, api: apiGame };
  state.evals = [];
  state.results = [];
  state.opening = null;
  state.ply = 0;
  state.hoverLine = null;
  const u = savedUser().toLowerCase();
  state.orientation = u && (headers.Black || '').toLowerCase() === u ? 'b' : 'w';
  board.orientation = state.orientation;
  showReviewShell();
  render();
  analyzeAll();
}

// ---------- Analysis ----------

async function analyzeAll() {
  const gen = ++state.gen;
  const { fens } = state.game;
  const d = depth();
  const eng = getEngine();
  state.evals = [];
  state.results = [];
  state.analyzing = true;
  await eng.newGame();
  const t0 = performance.now();
  for (let i = 0; i < fens.length; i++) {
    if (gen !== state.gen) return;
    const ev = C.terminalEval(fens[i]) || C.makeEval(await eng.analyze(fens[i], d));
    if (gen !== state.gen) return;
    state.evals[i] = ev;
    const { results, opening } = C.classifyGame(state.game, state.evals, state.results);
    state.results = results;
    if (opening) state.opening = opening;
    const done = i + 1;
    const eta = ((performance.now() - t0) / done) * (fens.length - done) / 1000;
    setProgress(done / fens.length, done < fens.length
      ? `Analyzing position ${done}/${fens.length} (depth ${d}) — about ${Math.ceil(eta)}s left`
      : `Analysis complete: ${fens.length} positions at depth ${d}.`);
    render();
  }
  state.analyzing = false;
}

function setProgress(frac, text) {
  $('#progressBar').style.width = `${Math.round(frac * 100)}%`;
  $('#progressText').textContent = text;
}

// ---------- Rendering ----------

function showHome() {
  $('#home').hidden = false;
  $('#review').hidden = true;
}

function showReviewShell() {
  $('#home').hidden = true;
  $('#review').hidden = false;
}

function render() {
  if (!state.game) return;
  renderBoard();
  renderPlayers();
  renderMoveCard();
  renderLines();
  renderSummary();
  renderMoveList();
  renderGraph();
}

function renderBoard() {
  const { fens, moves } = state.game;
  const p = state.ply;
  const fen = fens[p];
  const r = state.results[p - 1];
  const arrows = [];
  let badge = null;
  if (p > 0 && r) {
    badge = C.CLASSES[r.cls];
    if (!r.isBest && r.bestMove && !['book', 'forced'].includes(r.cls) && r.loss > 2) {
      arrows.push({ from: r.bestMove.slice(0, 2), to: r.bestMove.slice(2, 4), color: '#6aaa3a' });
    }
  }
  const ev = state.evals[p];
  if (state.hoverLine !== null && ev?.lines[state.hoverLine]) {
    const mv = ev.lines[state.hoverLine].move;
    arrows.length = 0;
    arrows.push({ from: mv.slice(0, 2), to: mv.slice(2, 4), color: '#3b82d6' });
  } else if ($('#showHint').checked && ev?.lines[0]) {
    const mv = ev.lines[0].move;
    arrows.push({ from: mv.slice(0, 2), to: mv.slice(2, 4), color: '#3b82d6', opacity: 0.6 });
  }
  board.render(fen, { lastMove: p > 0 ? moves[p - 1] : null, arrows, badge });

  // Eval bar
  const bar = $('#evalbar');
  bar.classList.toggle('flipped', state.orientation === 'b');
  const txt = bar.querySelector('.txt');
  if (ev) {
    const cpW = whiteCp(fen, ev.cp);
    bar.querySelector('.fill').style.height = `${C.winPercent(cpW)}%`;
    txt.textContent = C.formatEval(cpW).replace('+', '');
    const whiteAhead = cpW >= 0;
    const atTop = state.orientation === 'w' ? !whiteAhead : whiteAhead;
    txt.classList.toggle('top', atTop);
    txt.style.color = whiteAhead ? '#222' : '#eee';
  } else {
    txt.textContent = '…';
  }
}

function playerHtml(color) {
  const h = state.game.headers;
  const api = state.game.api;
  const name = color === 'w' ? h.White : h.Black;
  const elo = color === 'w' ? h.WhiteElo : h.BlackElo;
  const accs = state.results.filter((r) => r.color === color).map((r) => r.accuracy);
  const acc = !state.analyzing && accs.length ? C.gameAccuracy(accs) : null;
  const cc = api?.accuracies ? api.accuracies[color === 'w' ? 'white' : 'black'] : null;
  return `<span>${color === 'w' ? '⚪' : '⚫'} ${esc(name || (color === 'w' ? 'White' : 'Black'))}<span class="elo">${elo ? `(${esc(elo)})` : ''}</span></span>
    <span class="acc">${acc !== null ? `Accuracy ${acc.toFixed(1)}` : ''}${cc ? ` · chess.com ${cc.toFixed(1)}` : ''}</span>`;
}

function renderPlayers() {
  const top = state.orientation === 'w' ? 'b' : 'w';
  $('#playerTop').innerHTML = playerHtml(top);
  $('#playerBottom').innerHTML = playerHtml(top === 'w' ? 'b' : 'w');
}

function renderMoveCard() {
  const p = state.ply;
  const card = $('#moveCard');
  if (p === 0) {
    card.innerHTML = `<div class="movehead">Starting position</div><p class="desc">Use the ← → keys or click a move to step through the game.</p>`;
    return;
  }
  const m = state.game.moves[p - 1];
  const r = state.results[p - 1];
  const no = `${Math.ceil(p / 2)}${m.color === 'w' ? '.' : '...'}`;
  if (!r) {
    card.innerHTML = `<div class="movehead">${no} ${esc(m.san)}</div><p class="desc muted">Analyzing…</p>`;
    return;
  }
  const k = C.CLASSES[r.cls];
  const evAfter = state.evals[p];
  const evTxt = evAfter ? C.formatEval(whiteCp(state.game.fens[p], evAfter.cp)) : '';
  let html = `<div class="movehead">${iconHtml(r.cls, true)}<span>${no} ${esc(m.san)} — <span style="color:${k.color}">${k.label}</span></span><span class="ev">${evTxt}</span></div>
    <p class="desc">${DESC[r.cls]}</p>`;
  if (!['book', 'forced'].includes(r.cls)) {
    html += `<p class="desc small muted">${m.color === 'w' ? 'White' : 'Black'}'s win chance: ${r.wBest.toFixed(0)}% (with the best move) → ${r.wAfter.toFixed(0)}% · move accuracy ${r.accuracy.toFixed(0)}</p>`;
  }
  if (!r.isBest && r.bestMove) {
    const before = state.game.fens[p - 1];
    const bl = state.evals[p - 1].lines[0];
    const pv = pvToSan(before, bl.pv, 8);
    html += `<div class="bestline">Best move: <b>${esc(uciToSan(before, r.bestMove))}</b>
      <span class="muted">(${C.formatEval(whiteCp(before, C.scoreToCp(bl.score)))})</span><br>
      <span class="small muted">${esc(pv.join(' '))}</span></div>`;
  }
  card.innerHTML = html;
}

function renderLines() {
  const p = state.ply;
  const fen = state.game.fens[p];
  const ev = state.evals[p];
  const side = fen.split(' ')[1] === 'w' ? 'White' : 'Black';
  const card = $('#linesCard');
  if (!ev) { card.innerHTML = `<h2>Suggestions for this position</h2><p class="muted">Analyzing…</p>`; return; }
  if (!ev.lines.length) { card.innerHTML = `<h2>Suggestions for this position</h2><p class="muted">The game is over.</p>`; return; }
  card.innerHTML = `<h2>Suggestions for this position <span class="muted small">(${side} to move)</span></h2>` +
    ev.lines.map((l, i) => {
      const cpW = whiteCp(fen, C.scoreToCp(l.score));
      const pv = pvToSan(fen, l.pv, 10);
      return `<div class="line${state.hoverLine === i ? ' active' : ''}" data-line="${i}">
        <span class="ev ${cpW >= 0 ? 'w' : 'b'}">${C.formatEval(cpW)}</span>
        <span class="pv"><b>${esc(pv[0] || '')}</b> ${esc(pv.slice(1).join(' '))}</span></div>`;
    }).join('');
}

function renderSummary() {
  const card = $('#summary');
  const rs = state.results;
  const count = (color, cls) => rs.filter((r) => r.color === color && r.cls === cls).length;
  const acc = (color) => {
    const a = rs.filter((r) => r.color === color).map((r) => r.accuracy);
    return a.length ? C.gameAccuracy(a).toFixed(1) : '–';
  };
  const h = state.game.headers;
  card.innerHTML = `<table class="summary-table">
    <tr><td></td><td class="n">${esc(h.White || 'White')}</td><td class="n">${esc(h.Black || 'Black')}</td></tr>
    <tr class="accrow"><td class="muted" style="font-size:13px;font-weight:400">Accuracy</td><td class="n">${acc('w')}</td><td class="n">${acc('b')}</td></tr>
    ${C.SUMMARY_ORDER.map((cls) => `<tr><td><span class="lbl">${iconHtml(cls)} ${C.CLASSES[cls].label}</span></td>
      <td class="n" style="color:${C.CLASSES[cls].color}">${count('w', cls)}</td><td class="n" style="color:${C.CLASSES[cls].color}">${count('b', cls)}</td></tr>`).join('')}
  </table>
  <div class="opening">${state.opening ? 'Opening: ' + esc(state.opening) : ''}${h.Termination ? ' · ' + esc(h.Termination) : ''}</div>`;
}

function renderMoveList() {
  const box = $('#moveList');
  const { moves } = state.game;
  let html = '';
  for (let i = 0; i < moves.length; i += 2) {
    html += `<div class="mrow"><span class="no">${i / 2 + 1}.</span>`;
    for (const j of [i, i + 1]) {
      if (j >= moves.length) { html += '<span></span>'; continue; }
      const r = state.results[j];
      html += `<span class="mv${state.ply === j + 1 ? ' cur' : ''}" data-ply="${j + 1}">${r ? iconHtml(r.cls) : ''}${esc(moves[j].san)}</span>`;
    }
    html += '</div>';
  }
  box.innerHTML = html;
  const cur = box.querySelector('.mv.cur');
  if (cur) {
    const top = cur.offsetTop - box.offsetTop;
    if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - 30) box.scrollTop = top - box.clientHeight / 2;
  }
}

function renderGraph() {
  const svg = $('#graph');
  const { fens } = state.game;
  const n = fens.length - 1 || 1;
  const W = 600, H = 110;
  const pts = [];
  for (let i = 0; i < fens.length; i++) {
    const ev = state.evals[i];
    if (!ev) break;
    const w = C.winPercent(whiteCp(fens[i], ev.cp));
    pts.push([(i / n) * W, H - (w / 100) * H]);
  }
  let html = `<line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#777" stroke-width="1" stroke-dasharray="3 3"/>`;
  if (pts.length) {
    const d = `M0,${H} ` + pts.map(([x, y]) => `L${x.toFixed(1)},${y.toFixed(1)}`).join(' ') + ` L${pts[pts.length - 1][0].toFixed(1)},${H} Z`;
    html += `<path d="${d}" fill="#f0f0f0"/>`;
    state.results.forEach((r, i) => {
      if (!['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(r.cls) || !pts[i + 1]) return;
      const [x, y] = pts[i + 1];
      html += `<circle cx="${x}" cy="${y}" r="4" fill="${C.CLASSES[r.cls].color}" stroke="#fff" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
    });
  }
  const cx = (state.ply / n) * W;
  html += `<line x1="${cx}" y1="0" x2="${cx}" y2="${H}" stroke="#6aaa3a" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
  svg.innerHTML = html;
}

// ---------- Controls ----------

function go(ply) {
  if (!state.game) return;
  state.ply = Math.max(0, Math.min(state.game.moves.length, ply));
  state.hoverLine = null;
  render();
}

function nav(action) {
  if (action === 'start') go(0);
  else if (action === 'prev') go(state.ply - 1);
  else if (action === 'next') go(state.ply + 1);
  else if (action === 'end') go(Infinity);
  else if (action === 'flip') {
    state.orientation = state.orientation === 'w' ? 'b' : 'w';
    board.orientation = state.orientation;
    render();
  }
}

document.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => nav(b.dataset.nav)));
$('#showHint').addEventListener('change', render);

document.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  const map = { ArrowLeft: 'prev', ArrowRight: 'next', Home: 'start', End: 'end', f: 'flip', F: 'flip' };
  if (map[e.key]) { e.preventDefault(); nav(map[e.key]); }
});

$('#moveList').addEventListener('click', (e) => {
  const el = e.target.closest('[data-ply]');
  if (el) go(Number(el.dataset.ply));
});

$('#linesCard').addEventListener('mouseover', (e) => {
  const el = e.target.closest('[data-line]');
  const v = el ? Number(el.dataset.line) : null;
  if (v !== state.hoverLine) { state.hoverLine = v; renderBoard(); }
});
$('#linesCard').addEventListener('mouseleave', () => { state.hoverLine = null; renderBoard(); });

$('#graph').addEventListener('click', (e) => {
  if (!state.game) return;
  const rect = e.currentTarget.getBoundingClientRect();
  go(Math.round(((e.clientX - rect.left) / rect.width) * state.game.moves.length));
});

$('#loadForm').addEventListener('submit', (e) => {
  e.preventDefault();
  loadFromQuery($('#query').value);
});

$('#pgnBtn').addEventListener('click', () => {
  const t = $('#pgn').value.trim();
  if (t) loadPgn(t);
});

$('#depth').addEventListener('change', () => {
  localStorage.setItem('depth', $('#depth').value);
  if (state.game) analyzeAll(); // re-analyze at the new depth
});

// ---------- Startup ----------

$('#depth').value = localStorage.getItem('depth') || '14';
const params = new URLSearchParams(location.search);
if (params.get('url')) {
  $('#query').value = params.get('url');
  loadFromUrl(params.get('url'));
} else if (savedUser()) {
  $('#query').value = savedUser();
  loadRecent(savedUser());
}
window.addEventListener('popstate', () => location.reload());
