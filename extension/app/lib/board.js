// Simple HTML/SVG board: pieces, last-move squares, arrows, classification badge.

const FILES = 'abcdefgh';

export class Board {
  constructor(el) {
    this.el = el;
    this.orientation = 'w';
    el.classList.add('board');
    this.squares = document.createElement('div');
    this.squares.className = 'squares';
    this.overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.overlay.setAttribute('viewBox', '0 0 800 800');
    this.overlay.classList.add('arrows');
    el.append(this.squares, this.overlay);
  }

  _xy(sq) {
    let f = FILES.indexOf(sq[0]);
    let r = Number(sq[1]) - 1;
    if (this.orientation === 'w') return { x: f, y: 7 - r };
    return { x: 7 - f, y: r };
  }

  render(fen, { lastMove, arrows = [], badge } = {}) {
    const rows = fen.split(' ')[0].split('/');
    const pieces = {};
    rows.forEach((row, ri) => {
      let fi = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) fi += Number(ch);
        else {
          const color = ch === ch.toUpperCase() ? 'w' : 'b';
          pieces[FILES[fi] + (8 - ri)] = color + ch.toUpperCase();
          fi++;
        }
      }
    });

    const frag = document.createDocumentFragment();
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const f = this.orientation === 'w' ? x : 7 - x;
      const r = this.orientation === 'w' ? 7 - y : y;
      const sq = FILES[f] + (r + 1);
      const d = document.createElement('div');
      d.className = 'sq ' + ((f + r) % 2 === 0 ? 'dark' : 'light');
      if (lastMove && (sq === lastMove.from || sq === lastMove.to)) {
        d.classList.add('last');
        if (badge && sq === lastMove.to) d.style.setProperty('--hl', badge.color + '88');
      }
      if (pieces[sq]) {
        const img = document.createElement('img');
        img.src = `pieces/${pieces[sq]}.svg`;
        img.alt = pieces[sq];
        img.draggable = false;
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

  _arrows(arrows) {
    const ns = 'http://www.w3.org/2000/svg';
    this.overlay.replaceChildren();
    const defs = document.createElementNS(ns, 'defs');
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
      const line = document.createElementNS(ns, 'line');
      Object.entries({ x1, y1, x2: ex, y2: ey, stroke: a.color, 'stroke-width': a.width || 16, 'stroke-linecap': 'round', opacity: a.opacity ?? 0.85, 'marker-end': `url(#${id})` })
        .forEach(([k, v]) => line.setAttribute(k, v));
      this.overlay.append(line);
    });
  }
}
