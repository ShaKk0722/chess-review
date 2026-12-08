// Move tree: the game's main line plus any number of nested variations.
// Each node is a position; node.move is the move that led to it (null for the root).

import { Chess } from './chess.js';
import { openingInfo } from './classify.js';

export class MoveTree {
  constructor(startFen) {
    this.nextId = 0;
    this.nodes = new Map();
    this.root = this._make(null, null, startFen);
    this.root.book = true;
  }

  _make(parent, move, fen) {
    const node = {
      id: this.nextId++,
      parent,
      move,
      fen,
      children: [],
      ply: parent ? parent.ply + 1 : 0,
      eval: null,
      result: null,
      isGame: false,
      openingName: parent ? openingInfo(fen) : null,
      book: false,
    };
    node.book = parent ? parent.book && node.openingName !== null : true;
    this.nodes.set(node.id, node);
    return node;
  }

  /** Build a tree from a list of chess.js verbose moves (the game). Returns the game nodes [root, ...]. */
  static fromMoves(moves) {
    const tree = new MoveTree(moves[0].before);
    const line = [tree.root];
    tree.root.isGame = true;
    let cur = tree.root;
    for (const m of moves) {
      cur = tree._append(cur, m);
      cur.isGame = true;
      line.push(cur);
    }
    tree.gameLine = line;
    return tree;
  }

  _append(parent, move) {
    const node = this._make(parent, move, move.after);
    parent.children.push(node);
    return node;
  }

  /** Play a move (from, to, promotion?) from node. Reuses an existing child if it's the same move. */
  play(node, from, to, promotion) {
    let m;
    try {
      m = new Chess(node.fen).move({ from, to, promotion: promotion || 'q' });
    } catch {
      return null;
    }
    const existing = node.children.find((c) => c.move.lan === m.lan);
    return existing || this._append(node, m);
  }

  /** Play a sequence of UCI moves from node; returns the last node reached. */
  playUci(node, ucis) {
    let cur = node;
    for (const u of ucis) {
      const next = this.play(cur, u.slice(0, 2), u.slice(2, 4), u[4]);
      if (!next) break;
      cur = next;
    }
    return cur;
  }

  /** Is the node on the current main line (root -> first child -> first child ...)? */
  isMainline(node) {
    for (let n = node; n.parent; n = n.parent) if (n.parent.children[0] !== n) return false;
    return true;
  }

  /** Move the closest variation containing node one level up (like "promote variation"). */
  promote(node) {
    for (let n = node; n.parent; n = n.parent) {
      const sib = n.parent.children;
      const i = sib.indexOf(n);
      if (i > 0) {
        sib.splice(i, 1);
        sib.splice(i - 1, 0, n);
        return true;
      }
    }
    return false;
  }

  /** Make node's whole path the main line. */
  makeMainline(node) {
    for (let n = node; n.parent; n = n.parent) {
      const sib = n.parent.children;
      const i = sib.indexOf(n);
      if (i > 0) { sib.splice(i, 1); sib.unshift(n); }
    }
  }

  /** Can this node be deleted? Moves of the actual game are kept. */
  canDelete(node) {
    return !!node.parent && !node.isGame;
  }

  /** Delete node and everything after it. Returns the parent. */
  delete(node) {
    if (!this.canDelete(node)) return node;
    const sib = node.parent.children;
    sib.splice(sib.indexOf(node), 1);
    const stack = [node];
    while (stack.length) {
      const n = stack.pop();
      this.nodes.delete(n.id);
      stack.push(...n.children);
    }
    return node.parent;
  }

  /** Is `node` inside the subtree of `ancestor` (or equal)? */
  static within(node, ancestor) {
    for (let n = node; n; n = n.parent) if (n === ancestor) return true;
    return false;
  }

  /** The closest node on the actual game line (node itself, or an ancestor). */
  static gameAncestor(node) {
    let n = node;
    while (n && !n.isGame) n = n.parent;
    return n;
  }

  /** Last node of the main line starting at node. */
  static lineEnd(node) {
    let n = node;
    while (n.children.length) n = n.children[0];
    return n;
  }
}

/** "12." for a white move, "12..." for a black move. */
export function moveNumber(node) {
  const full = Number(node.parent.fen.split(' ')[5]);
  return node.move.color === 'w' ? `${full}.` : `${full}...`;
}

/**
 * Render the continuation after `parent` (main child + nested alternatives) as a list of tokens.
 * tok(node, showNumber) renders one move; open/close wrap a variation.
 */
export function renderLine(parent, tok, { open = (s) => `(${s})`, join = (a) => a.join(' ') } = {}, forceNum = false) {
  const out = [];
  let p = parent;
  let force = forceNum;
  while (p.children.length) {
    const [main, ...alts] = p.children;
    out.push(tok(main, force || main.move.color === 'w'));
    force = false;
    for (const a of alts) {
      out.push(open(join([tok(a, true), ...renderLine(a, tok, { open, join })])));
      force = true;
    }
    p = main;
  }
  return out;
}

/** Export the whole tree (main line + variations) as PGN, with NAGs for classified moves. */
export function toPgn(tree, headers = {}, nag = {}) {
  const tok = (n, num) => {
    const glyph = n.result && nag[n.result.cls] ? ' ' + nag[n.result.cls] : '';
    return (num ? moveNumber(n) + ' ' : '') + n.move.san + glyph;
  };
  const result = headers.Result || '*';
  const tags = Object.entries(headers).map(([k, v]) => `[${k} "${String(v).replace(/"/g, '\\"')}"]`).join('\n');
  const body = renderLine(tree.root, tok).join(' ') + ' ' + result;
  // Wrap at ~80 characters like most PGN writers
  const lines = [];
  let line = '';
  for (const word of body.split(' ')) {
    if ((line + ' ' + word).trim().length > 80) { lines.push(line); line = word; } else line = (line + ' ' + word).trim();
  }
  if (line) lines.push(line);
  return (tags ? tags + '\n\n' : '') + lines.join('\n') + '\n';
}
