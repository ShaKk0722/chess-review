// Simple HTML/SVG board: pieces, last-move squares, arrows, classification badge,
// plus click-to-move and drag-and-drop with a promotion chooser.

const FILES = 'abcdefgh';
const NS = 'http://www.w3.org/2000/svg';
const PROMO_NAMES = { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' };

export class Board {
  constructor(el) {
    this.el = el;
    this.orientation = 'w';
    this.pieces = {};
    this.opts = {};
    this.selected = null;
    this.drag = null;
    this.pending = null; // render deferred while dragging / choosing a promotion
    el.classList.add('board');
    this.squares = document.createElement('div');
    this.squares.className = 'squares';
    this.overlay = document.createElementNS(NS, 'svg');
    this.overlay.setAttribute('viewBox', '0 0 800 800');
    this.overlay.classList.add('arrows');
    el.append(this.squares, this.overlay);
    el.addEventListener('pointerdown', (e) => this._down(e));
    el.addEventListener('pointermove', (e) => this._move(e));
    el.addEventListener('pointerup', (e) => this._up(e));
    el.addEventListener('pointercancel', () => this._cancelDrag());
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  get busy() { return !!(this.drag || this.promo); }

  _xy(sq) {
    const f = FILES.indexOf(sq[0]);
    const r = Number(sq[1]) - 1;
    return this.orientation === 'w' ? { x: f, y: 7 - r } : { x: 7 - f, y: r };
  }

  _squareAt(clientX, clientY) {
    const rect = this.el.getBoundingClientRect();
    const x = Math.floor(((clientX - rect.left) / rect.width) * 8);
    const y = Math.floor(((clientY - rect.top) / rect.height) * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    const f = this.orientation === 'w' ? x : 7 - x;
    const r = this.orientation === 'w' ? 7 - y : y;
    return FILES[f] + (r + 1);
  }

  /**
   * opts: { lastMove, arrows, badge, dests: Map<from, to[]>, onMove(from, to, promotion) }
   */
  render(fen, opts = {}) {
    // The position changed under an open promotion chooser (navigation, new game...):
    // the pending move no longer belongs to this position, so drop the chooser.
    if (this.promo && fen !== this.fen) this._closePromotion();
    if (this.busy) { this.pending = [fen, opts]; return; }
    if (fen !== this.fen) this.selected = null;
    this.fen = fen;
    this.opts = opts;
    this.pieces = parseFen(fen);
    this._draw();
  }

  _draw() {
    const { lastMove, arrows = [], badge, dests } = this.opts;
    const targets = this.selected && dests ? dests.get(this.selected) || [] : [];
    const frag = document.createDocumentFragment();
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const f = this.orientation === 'w' ? x : 7 - x;
      const r = this.orientation === 'w' ? 7 - y : y;
      const sq = FILES[f] + (r + 1);
      const d = document.createElement('div');
      d.className = 'sq ' + ((f + r) % 2 === 0 ? 'dark' : 'light');
      d.dataset.sq = sq;
      if (lastMove && (sq === lastMove.from || sq === lastMove.to)) {
        d.classList.add('last');
        if (badge && sq === lastMove.to) d.style.setProperty('--hl', badge.color + '88');
      }
      if (sq === this.selected) d.classList.add('selected');
      if (targets.includes(sq)) d.classList.add(this.pieces[sq] ? 'capture' : 'dest');
      if (this.pieces[sq]) {
        const img = document.createElement('img');
        img.src = `pieces/${this.pieces[sq]}.svg`;
        img.alt = this.pieces[sq];
        img.draggable = false;
        if (this.drag && this.drag.from === sq) img.classList.add('dragging-src');
        d.append(img);
      }
      if (x === 0) d.insertAdjacentHTML('beforeend', `<span class="coord rank">${r + 1}</span>`);
      if (y === 7) d.insertAdjacentHTML('beforeend', `<span class="coord file">${FILES[f]}</span>`);
      if (badge && lastMove && sq === lastMove.to) {
        const b = document.createElement('span');
        b.className = 'badge';
        b.style.background = badge.color;
        b.textContent = badge.symbol;
        b.title = badge.label;
        d.append(b);
      }
      frag.append(d);
    }
    this.squares.replaceChildren(frag);
    this._arrows(arrows);
  }

  _flushPending() {
    if (this.pending && !this.busy) {
      const [fen, opts] = this.pending;
      this.pending = null;
      this.render(fen, opts);
    } else if (!this.busy) {
      this._draw();
    }
  }

  // ---------- Interaction ----------

  _canMoveFrom(sq) {
    return !!(sq && this.opts.dests && this.opts.dests.has(sq));
  }

  _down(e) {
    if (e.button !== 0 || this.promo) return;
    const sq = this._squareAt(e.clientX, e.clientY);
    if (!sq) return;
    // Click-to-move: a piece is selected and this is one of its targets
    if (this.selected && (this.opts.dests?.get(this.selected) || []).includes(sq)) {
      const from = this.selected;
      this.selected = null;
      this._tryMove(from, sq);
      return;
    }
    if (!this._canMoveFrom(sq)) {
      if (this.selected) { this.selected = null; this._draw(); }
      return;
    }
    e.preventDefault();
    this.el.setPointerCapture(e.pointerId);
    const wasSelected = this.selected === sq;
    this.selected = sq;
    const ghost = document.createElement('img');
    ghost.src = `pieces/${this.pieces[sq]}.svg`;
    ghost.className = 'ghost';
    this.el.append(ghost);
    this.drag = { from: sq, ghost, wasSelected, moved: false, startX: e.clientX, startY: e.clientY };
    this._positionGhost(e);
    this._draw();
  }

  _positionGhost(e) {
    const rect = this.el.getBoundingClientRect();
    const size = rect.width / 8;
    const g = this.drag.ghost;
    g.style.width = g.style.height = `${size}px`;
    g.style.left = `${e.clientX - rect.left - size / 2}px`;
    g.style.top = `${e.clientY - rect.top - size / 2}px`;
  }

  _move(e) {
    if (!this.drag) return;
    if (Math.hypot(e.clientX - this.drag.startX, e.clientY - this.drag.startY) > 4) this.drag.moved = true;
    this._positionGhost(e);
  }

  _up(e) {
    if (!this.drag) return;
    const { from, wasSelected, moved } = this.drag;
    const to = this._squareAt(e.clientX, e.clientY);
    this._cancelDrag(true);
    if (to && to !== from && (this.opts.dests?.get(from) || []).includes(to)) {
      this.selected = null;
      this._tryMove(from, to);
      return;
    }
    // Clicking an already-selected piece (without dragging) deselects it
    if (to === from && wasSelected && !moved) this.selected = null;
    this._flushPending();
  }

  _cancelDrag(keepSelection = false) {
    if (!this.drag) return;
    this.drag.ghost.remove();
    this.drag = null;
    if (!keepSelection) { this.selected = null; this._flushPending(); }
  }

  _tryMove(from, to) {
    const piece = this.pieces[from];
    const lastRank = to[1] === '8' || to[1] === '1';
    if (piece && piece[1] === 'P' && lastRank) {
      this._choosePromotion(from, to, piece[0]);
      return;
    }
    this._flushPending();
    this.opts.onMove?.(from, to);
  }

  _choosePromotion(from, to, color) {
    // Redraw first: clears the faded drag source, the selection and the move dots
    // that would otherwise stay frozen under the chooser.
    this._draw();
    const box = document.createElement('div');
    box.className = 'promo';
    box.innerHTML = '<div class="promo-inner">' + ['q', 'r', 'b', 'n'].map((p) =>
      `<button type="button" data-p="${p}" title="${PROMO_NAMES[p]}"><img src="pieces/${color}${p.toUpperCase()}.svg" alt="${PROMO_NAMES[p]}"></button>`).join('') + '</div>';
    const fen = this.fen;
    const done = (p) => {
      this._closePromotion();
      // Only play the move if the board still shows the position it was chosen in
      if (p && this.fen === fen) this.opts.onMove?.(from, to, p);
    };
    const onKey = (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); done(null); }
    };
    box.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const b = e.target.closest('[data-p]');
      done(b ? b.dataset.p : null);
    });
    // Block the review's keyboard navigation while choosing (it would change the position)
    document.addEventListener('keydown', onKey, true);
    this.promo = { box, onKey };
    this.el.append(box);
  }

  _closePromotion() {
    if (!this.promo) return;
    this.promo.box.remove();
    document.removeEventListener('keydown', this.promo.onKey, true);
    this.promo = null;
    this._flushPending();
  }

  // ---------- Arrows ----------

  _arrows(arrows) {
    this.overlay.replaceChildren();
    const defs = document.createElementNS(NS, 'defs');
    this.overlay.append(defs);
    arrows.forEach((a, i) => {
      const id = 'ah' + i;
      defs.insertAdjacentHTML('beforeend',
        `<marker id="${id}" markerWidth="4" markerHeight="4" refX="2.2" refY="2" orient="auto"><path d="M0,0 L4,2 L0,4 z" fill="${a.color}"/></marker>`);
      const p = this._xy(a.from), q = this._xy(a.to);
      const x1 = p.x * 100 + 50, y1 = p.y * 100 + 50, x2 = q.x * 100 + 50, y2 = q.y * 100 + 50;
      const len = Math.hypot(x2 - x1, y2 - y1);
      const shorten = 28;
      const ex = x2 - ((x2 - x1) / len) * shorten, ey = y2 - ((y2 - y1) / len) * shorten;
      const line = document.createElementNS(NS, 'line');
      Object.entries({ x1, y1, x2: ex, y2: ey, stroke: a.color, 'stroke-width': a.width || 16, 'stroke-linecap': 'round', opacity: a.opacity ?? 0.85, 'marker-end': `url(#${id})` })
        .forEach(([k, v]) => line.setAttribute(k, v));
      this.overlay.append(line);
    });
  }
}

function parseFen(fen) {
  const pieces = {};
  fen.split(' ')[0].split('/').forEach((row, ri) => {
    let fi = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) fi += Number(ch);
      else {
        pieces[FILES[fi] + (8 - ri)] = (ch === ch.toUpperCase() ? 'w' : 'b') + ch.toUpperCase();
        fi++;
      }
    }
  });
  return pieces;
}
