import { Chess } from './lib/chess.js';
import { Engine, workerTransport } from './lib/engine.js';
import * as C from './lib/classify.js';
import { Board } from './lib/board.js';
import { MoveTree, moveNumber, renderLine, toPgn } from './lib/tree.js';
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
  tree: null,      // MoveTree (game line + variations)
  cur: null,       // node being viewed
  headers: {},
  api: null,       // game object from the chess.com API (ratings, chess.com accuracy)
  opening: null,
  gen: 0,          // bumps when a new game is loaded or the depth changes
  orientation: 'w',
  hoverLine: null,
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
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch { return uci; }
}

/** PV (UCI) -> [{ text, uci index }] with move numbers. */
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

const gameLine = () => state.tree.gameLine;
const gameMoves = () => gameLine().slice(1);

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

  state.tree = MoveTree.fromMoves(moves);
  state.cur = state.tree.root;
  // chess.js fills missing tags with '?'
  state.headers = Object.fromEntries(Object.entries(headers).filter(([, v]) => v && !/^[?.]+$/.test(v)));
  state.api = apiGame;
  state.opening = null;
  state.hoverLine = null;
  const u = savedUser().toLowerCase();
  state.orientation = u && (headers.Black || '').toLowerCase() === u ? 'b' : 'w';
  board.orientation = state.orientation;
  showReviewShell();
  render();
  startAnalysis();
}

// ---------- Analysis (one engine, prioritized queue) ----------

let wake = null;
/** New work is available (a new node, or the user moved to another position). */
function kick() { if (wake) { const w = wake; wake = null; w(); } }

/** What to analyze next: the viewed position first, then the game, then the remaining variation nodes. */
function pickNext() {
  const c = state.cur;
  for (const n of [c, c.parent, ...c.children]) if (n && !n.eval) return n;
  for (const n of gameLine()) if (!n.eval) return n;
  for (const n of state.tree.nodes.values()) if (!n.eval) return n;
  return null;
}

async function startAnalysis() {
  const gen = ++state.gen;
  const tree = state.tree;
  for (const n of tree.nodes.values()) { n.eval = null; n.result = null; }
  const eng = getEngine();
  await eng.newGame();
  const t0 = performance.now();
  let gameDone = 0;
  kick();
  while (gen === state.gen) {
    const node = pickNext();
    if (!node) {
      updateProgress(t0);
      await new Promise((r) => { wake = r; });
      continue;
    }
    const ev = C.terminalEval(node.fen) || C.makeEval(await eng.analyze(node.fen, depth()));
    if (gen !== state.gen) return;
    if (!tree.nodes.has(node.id)) continue; // deleted meanwhile
    node.eval = ev;
    if (node.isGame) gameDone++;
    classifyTree();
    updateProgress(t0, gameDone);
    render();
  }
}

/** Classify every node whose position and parent position both have an engine eval. */
function classifyTree() {
  const stack = [state.tree.root];
  while (stack.length) {
    const n = stack.pop();
    stack.push(...n.children);
    const p = n.parent;
    if (!p || !n.eval || !p.eval) continue;
    const needsPrev = p.parent && !p.result;
    if (n.result && !(n.result.noPrev && p.result)) continue;
    n.result = C.classifyMove({
      fenBefore: p.fen, fenAfter: n.fen, move: n.move, prevMove: p.move, prevResult: p.result,
      isBook: n.book, eb: p.eval, ea: n.eval,
    });
    n.result.noPrev = !!needsPrev;
  }
  // Opening name = deepest named book position of the actual game
  state.opening = null;
  for (const n of gameMoves()) {
    if (!n.book) break;
    if (n.openingName) state.opening = n.openingName;
  }
}

function updateProgress(t0, gameDone) {
  const total = gameLine().length;
  const done = gameLine().filter((n) => n.eval).length;
  const pendingVar = [...state.tree.nodes.values()].some((n) => !n.eval && !n.isGame);
  if (done < total) {
    const per = (performance.now() - t0) / Math.max(1, gameDone || done);
    setProgress(done / total, `Analyzing position ${done}/${total} (depth ${depth()}) — about ${Math.ceil((per * (total - done)) / 1000)}s left`);
  } else {
    setProgress(1, `Analysis complete: ${total} positions at depth ${depth()}.` + (pendingVar ? ' Analyzing variation…' : ''));
  }
}

function setProgress(frac, text) {
  $('#progressBar').style.width = `${Math.round(frac * 100)}%`;
  $('#progressText').textContent = text;
}

// ---------- Tree actions ----------

function goTo(node) {
  if (!node) return;
  state.cur = node;
  state.hoverLine = null;
  render();
  kick();
}

function playMove(from, to, promotion) {
  const node = state.tree.play(state.cur, from, to, promotion);
  if (node) goTo(node);
}

/** Play the suggested line `lineIdx` up to (and including) move `k` from the current position. */
function playPv(lineIdx, k) {
  const ev = state.cur.eval;
  const line = ev?.lines[lineIdx];
  if (!line) return;
  goTo(state.tree.playUci(state.cur, line.pv.slice(0, k + 1)));
}

function promoteCur() { if (state.tree.promote(state.cur)) render(); }
function makeMainCur() { state.tree.makeMainline(state.cur); render(); }

function deleteCur() {
  if (!state.tree.canDelete(state.cur)) return;
  goTo(state.tree.delete(state.cur));
}

function pgnText() {
  return toPgn(state.tree, { ...state.headers, Annotator: 'Chess Game Review (Stockfish)' }, C.NAG);
}

async function copyPgn(btn) {
  try {
    await navigator.clipboard.writeText(pgnText());
    flash(btn, 'Copied!');
  } catch {
    flash(btn, 'Copy failed');
  }
}

function downloadPgn() {
  const h = state.headers;
  const name = `${h.White || 'white'}_vs_${h.Black || 'black'}_${(h.Date || '').replace(/\./g, '-')}.pgn`.replace(/[^\w.-]+/g, '_');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([pgnText()], { type: 'application/x-chess-pgn' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function flash(btn, text) {
  const old = btn.textContent;
  btn.textContent = text;
  setTimeout(() => { btn.textContent = old; }, 1200);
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
  if (!state.tree) return;
  renderBoard();
  renderPlayers();
  renderMoveCard();
  renderLines();
  renderSummary();
  renderMoveList();
  renderGraph();
}

function legalDests(fen) {
  const dests = new Map();
  for (const m of new Chess(fen).moves({ verbose: true })) {
    if (!dests.has(m.from)) dests.set(m.from, []);
    dests.get(m.from).push(m.to);
  }
  return dests;
}

function renderBoard() {
  const node = state.cur;
  const r = node.result;
  const arrows = [];
  let badge = null;
  if (node.move && r) {
    badge = C.CLASSES[r.cls];
    if (!r.isBest && r.bestMove && !['book', 'forced'].includes(r.cls) && r.loss > 2) {
      arrows.push({ from: r.bestMove.slice(0, 2), to: r.bestMove.slice(2, 4), color: '#6aaa3a' });
    }
  }
  const ev = node.eval;
  if (state.hoverLine !== null && ev?.lines[state.hoverLine]) {
    const mv = ev.lines[state.hoverLine].move;
    arrows.length = 0;
    arrows.push({ from: mv.slice(0, 2), to: mv.slice(2, 4), color: '#3b82d6' });
  } else if ($('#showHint').checked && ev?.lines[0]) {
    const mv = ev.lines[0].move;
    arrows.push({ from: mv.slice(0, 2), to: mv.slice(2, 4), color: '#3b82d6', opacity: 0.6 });
  }
  board.render(node.fen, { lastMove: node.move, arrows, badge, dests: legalDests(node.fen), onMove: playMove });

  // Eval bar
  const bar = $('#evalbar');
  bar.classList.toggle('flipped', state.orientation === 'b');
  const txt = bar.querySelector('.txt');
  if (ev) {
    const cpW = whiteCp(node.fen, ev.cp);
    bar.querySelector('.fill').style.height = `${C.winPercent(cpW)}%`;
    txt.textContent = C.formatEval(cpW).replace('+', '');
    const whiteAhead = cpW >= 0;
    txt.classList.toggle('top', state.orientation === 'w' ? !whiteAhead : whiteAhead);
    txt.style.color = whiteAhead ? '#222' : '#eee';
  } else {
    txt.textContent = '…';
  }
}

function gameAnalyzed() {
  return gameMoves().every((n) => n.result);
}

function playerHtml(color) {
  const h = state.headers;
  const name = color === 'w' ? h.White : h.Black;
  const elo = color === 'w' ? h.WhiteElo : h.BlackElo;
  const accs = gameMoves().filter((n) => n.result && n.move.color === color).map((n) => n.result.accuracy);
  const acc = gameAnalyzed() && accs.length ? C.gameAccuracy(accs) : null;
  const cc = state.api?.accuracies ? state.api.accuracies[color === 'w' ? 'white' : 'black'] : null;
  return `<span>${color === 'w' ? '⚪' : '⚫'} ${esc(name || (color === 'w' ? 'White' : 'Black'))}<span class="elo">${elo ? `(${esc(elo)})` : ''}</span></span>
    <span class="acc">${acc !== null ? `Accuracy ${acc.toFixed(1)}` : ''}${cc ? ` · chess.com ${cc.toFixed(1)}` : ''}</span>`;
}

function renderPlayers() {
  const top = state.orientation === 'w' ? 'b' : 'w';
  $('#playerTop').innerHTML = playerHtml(top);
  $('#playerBottom').innerHTML = playerHtml(top === 'w' ? 'b' : 'w');
}

function renderMoveCard() {
  const node = state.cur;
  const card = $('#moveCard');
  const varTag = node.move && !node.isGame ? '<span class="vartag" title="Not played in the game">Variation</span>' : '';
  if (!node.move) {
    card.innerHTML = `<div class="movehead">Starting position</div><p class="desc">Use the ← → keys or click a move to step through the game. Move the pieces on the board to try your own ideas.</p>`;
    return;
  }
  const no = moveNumber(node);
  const r = node.result;
  if (!r) {
    card.innerHTML = `<div class="movehead">${no} ${esc(node.move.san)}${varTag}</div><p class="desc muted">Analyzing…</p>`;
    return;
  }
  const k = C.CLASSES[r.cls];
  const evTxt = node.eval ? C.formatEval(whiteCp(node.fen, node.eval.cp)) : '';
  let html = `<div class="movehead">${iconHtml(r.cls, true)}<span>${no} ${esc(node.move.san)} — <span style="color:${k.color}">${k.label}</span></span>${varTag}<span class="ev">${evTxt}</span></div>
    <p class="desc">${DESC[r.cls]}</p>`;
  if (!['book', 'forced'].includes(r.cls)) {
    html += `<p class="desc small muted">${node.move.color === 'w' ? 'White' : 'Black'}'s win chance: ${r.wBest.toFixed(0)}% (with the best move) → ${r.wAfter.toFixed(0)}% · move accuracy ${r.accuracy.toFixed(0)}</p>`;
  }
  if (!r.isBest && r.bestMove && !['book', 'forced'].includes(r.cls)) {
    const before = node.parent.fen;
    const bl = node.parent.eval.lines[0];
    const pv = pvToSan(before, bl.pv, 8);
    html += `<div class="bestline">Best move: <b>${esc(uciToSan(before, r.bestMove))}</b>
      <span class="muted">(${C.formatEval(whiteCp(before, C.scoreToCp(bl.score)))})</span>
      <button type="button" class="mini" id="tryBest" title="Play the best move on the board">Try it</button><br>
      <span class="small muted">${esc(pv.join(' '))}</span></div>`;
  }
  card.innerHTML = html;
}

function renderLines() {
  const node = state.cur;
  const fen = node.fen;
  const ev = node.eval;
  const side = fen.split(' ')[1] === 'w' ? 'White' : 'Black';
  const card = $('#linesCard');
  if (!ev) { card.innerHTML = `<h2>Suggestions for this position</h2><p class="muted">Analyzing…</p>`; return; }
  if (!ev.lines.length) { card.innerHTML = `<h2>Suggestions for this position</h2><p class="muted">The game is over.</p>`; return; }
  card.innerHTML = `<h2>Suggestions for this position <span class="muted small">(${side} to move · click a move to play the line)</span></h2>` +
    ev.lines.map((l, i) => {
      const cpW = whiteCp(fen, C.scoreToCp(l.score));
      const pv = pvToSan(fen, l.pv, 10);
      return `<div class="line${state.hoverLine === i ? ' active' : ''}" data-line="${i}">
        <span class="ev ${cpW >= 0 ? 'w' : 'b'}">${C.formatEval(cpW)}</span>
        <span class="pv">${pv.map((t, k) => `<span class="pvm${k === 0 ? ' first' : ''}" data-k="${k}">${esc(t)}</span>`).join(' ')}</span></div>`;
    }).join('');
}

function renderSummary() {
  const card = $('#summary');
  const rs = gameMoves().map((n) => n.result).filter(Boolean);
  const count = (color, cls) => rs.filter((r) => r.color === color && r.cls === cls).length;
  const acc = (color) => {
    const a = rs.filter((r) => r.color === color).map((r) => r.accuracy);
    return a.length ? C.gameAccuracy(a).toFixed(1) : '–';
  };
  const h = state.headers;
  const nameCell = (name) => `<th class="n name" title="${esc(name)}">${esc(name)}</th>`;
  const countCell = (color, cls) => {
    const n = count(color, cls);
    const tip = n ? `Go to ${n > 1 ? 'the first' : 'the'} ${C.CLASSES[cls].label.toLowerCase()} move${n > 1 ? ' (click again for the next)' : ''}` : '';
    return `<td class="n${n ? ' jump' : ''}" style="color:${C.CLASSES[cls].color}"${n ? ` data-jump="${cls}" data-color="${color}" title="${tip}"` : ''}>${n}</td>`;
  };
  card.innerHTML = `<table class="summary-table">
    <colgroup><col><col class="ncol"><col class="ncol"></colgroup>
    <tr><th></th>${nameCell(h.White || 'White')}${nameCell(h.Black || 'Black')}</tr>
    <tr class="accrow"><td class="muted" style="font-size:13px;font-weight:400">Accuracy</td><td class="n">${acc('w')}</td><td class="n">${acc('b')}</td></tr>
    ${C.SUMMARY_ORDER.map((cls) => `<tr><td><span class="lbl">${iconHtml(cls)} ${C.CLASSES[cls].label}</span></td>
      ${countCell('w', cls)}${countCell('b', cls)}</tr>`).join('')}
  </table>
  <div class="opening">${state.opening ? 'Opening: ' + esc(state.opening) : ''}${h.Termination ? ' · ' + esc(h.Termination) : ''}</div>`;
}

/** One clickable move in the move list. */
function moveToken(node, showNum) {
  const r = node.result;
  const cls = ['mv', node === state.cur ? 'cur' : '', node.isGame ? '' : 'alt'].join(' ');
  return `<span class="${cls}" data-id="${node.id}">${showNum ? `<span class="num">${moveNumber(node)}</span>` : ''}${r ? iconHtml(r.cls) : ''}${esc(node.move.san)}</span>`;
}

function renderMoveList() {
  const box = $('#moveList');
  const tree = state.tree;
  let html = '';
  let openRow = false;
  let node = tree.root.children[0];
  while (node) {
    const no = Number(node.parent.fen.split(' ')[5]);
    if (node.move.color === 'w') {
      html += `<div class="mrow"><span class="no">${no}.</span>${moveToken(node, false)}`;
      openRow = true;
    } else {
      if (!openRow) html += `<div class="mrow"><span class="no">${no}.</span><span class="mv empty">…</span>`;
      html += `${moveToken(node, false)}</div>`;
      openRow = false;
    }
    const alts = node.parent.children.slice(1);
    if (alts.length) {
      if (openRow) { html += '<span class="mv empty">…</span></div>'; openRow = false; }
      html += '<div class="vars">' + alts.map((a) =>
        `<div class="var">${[moveToken(a, true), ...renderLine(a, moveToken, { open: (s) => `<span class="paren">(</span>${s}<span class="paren">)</span>`, join: (x) => x.join(' ') })].join(' ')}</div>`).join('') + '</div>';
    }
    node = node.children[0];
  }
  if (openRow) html += '</div>';
  box.innerHTML = html;

  const cur = box.querySelector('.mv.cur');
  if (cur) {
    const top = cur.offsetTop - box.offsetTop;
    if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - 30) box.scrollTop = top - box.clientHeight / 2;
  }

  // Toolbar state
  const c = state.cur;
  const inVariation = !tree.isMainline(c);
  $('#btnPromote').disabled = !inVariation;
  $('#btnMain').disabled = !inVariation;
  $('#btnDelete').disabled = !tree.canDelete(c);
  $('#btnBack').hidden = c.isGame;
}

function renderGraph() {
  const svg = $('#graph');
  const line = gameLine();
  const n = line.length - 1 || 1;
  const W = 600, H = 110;
  const pts = [];
  for (let i = 0; i < line.length; i++) {
    const ev = line[i].eval;
    if (!ev) break;
    pts.push([(i / n) * W, H - (C.winPercent(whiteCp(line[i].fen, ev.cp)) / 100) * H]);
  }
  let html = `<line x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}" stroke="#777" stroke-width="1" stroke-dasharray="3 3"/>`;
  if (pts.length) {
    const d = `M0,${H} ` + pts.map(([x, y]) => `L${x.toFixed(1)},${y.toFixed(1)}`).join(' ') + ` L${pts[pts.length - 1][0].toFixed(1)},${H} Z`;
    html += `<path d="${d}" fill="#f0f0f0"/>`;
    line.forEach((node, i) => {
      const r = node.result;
      if (!r || !['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(r.cls) || !pts[i]) return;
      const [x, y] = pts[i];
      html += `<circle cx="${x}" cy="${y}" r="4" fill="${C.CLASSES[r.cls].color}" stroke="#fff" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
    });
  }
  const anchor = MoveTree.gameAncestor(state.cur);
  const cx = (line.indexOf(anchor) / n) * W;
  html += `<line x1="${cx}" y1="0" x2="${cx}" y2="${H}" stroke="#6aaa3a" stroke-width="2" vector-effect="non-scaling-stroke"${state.cur.isGame ? '' : ' stroke-dasharray="4 3"'}/>`;
  svg.innerHTML = html;
}

// ---------- Controls ----------

function siblingStep(dir) {
  const c = state.cur;
  if (!c.parent) return;
  const sib = c.parent.children;
  const i = sib.indexOf(c) + dir;
  if (i >= 0 && i < sib.length) goTo(sib[i]);
}

function nav(action) {
  if (!state.tree) return;
  const c = state.cur;
  if (action === 'start') goTo(state.tree.root);
  else if (action === 'prev') goTo(c.parent);
  else if (action === 'next') goTo(c.children[0]);
  else if (action === 'end') goTo(MoveTree.lineEnd(c));
  else if (action === 'up') siblingStep(-1);
  else if (action === 'down') siblingStep(1);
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
  const map = { ArrowLeft: 'prev', ArrowRight: 'next', ArrowUp: 'up', ArrowDown: 'down', Home: 'start', End: 'end', f: 'flip', F: 'flip' };
  if (map[e.key]) { e.preventDefault(); nav(map[e.key]); }
  else if (e.key === 'Delete' && state.tree) { e.preventDefault(); deleteCur(); }
});

$('#moveList').addEventListener('click', (e) => {
  const el = e.target.closest('[data-id]');
  if (el) goTo(state.tree.nodes.get(Number(el.dataset.id)));
});

$('#moveCard').addEventListener('click', (e) => {
  if (e.target.id === 'tryBest') {
    const r = state.cur.result;
    if (r?.bestMove) goTo(state.tree.playUci(state.cur.parent, [r.bestMove]));
  }
});

$('#linesCard').addEventListener('mouseover', (e) => {
  const el = e.target.closest('[data-line]');
  const v = el ? Number(el.dataset.line) : null;
  if (v !== state.hoverLine) { state.hoverLine = v; renderBoard(); }
});
$('#linesCard').addEventListener('mouseleave', () => { state.hoverLine = null; renderBoard(); });
$('#linesCard').addEventListener('click', (e) => {
  const line = e.target.closest('[data-line]');
  if (!line) return;
  const m = e.target.closest('[data-k]');
  playPv(Number(line.dataset.line), m ? Number(m.dataset.k) : 0);
});

$('#graph').addEventListener('click', (e) => {
  if (!state.tree) return;
  const rect = e.currentTarget.getBoundingClientRect();
  const line = gameLine();
  const i = Math.round(((e.clientX - rect.left) / rect.width) * (line.length - 1));
  goTo(line[Math.max(0, Math.min(line.length - 1, i))]);
});

$('#summary').addEventListener('click', (e) => {
  const cell = e.target.closest('[data-jump]');
  if (!cell) return;
  const matches = gameMoves().filter((n) => n.result?.cls === cell.dataset.jump && n.move.color === cell.dataset.color);
  if (!matches.length) return;
  const i = matches.indexOf(state.cur);
  goTo(matches[i >= 0 ? (i + 1) % matches.length : 0]);
});

$('#btnPromote').addEventListener('click', promoteCur);
$('#btnMain').addEventListener('click', makeMainCur);
$('#btnDelete').addEventListener('click', deleteCur);
$('#btnBack').addEventListener('click', () => goTo(MoveTree.gameAncestor(state.cur)));
$('#btnCopy').addEventListener('click', (e) => copyPgn(e.currentTarget));
$('#btnDownload').addEventListener('click', downloadPgn);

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
  if (state.tree) startAnalysis(); // re-analyze everything at the new depth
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
