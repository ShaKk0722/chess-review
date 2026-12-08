// Wrapper UCI cho Stockfish. "transport" = { post(cmd), onLine(cb) } để dùng được cả với Web Worker lẫn Node (test).

export function workerTransport(path) {
  const worker = new Worker(path);
  return {
    post: (cmd) => worker.postMessage(cmd),
    onLine: (cb) => { worker.onmessage = (e) => cb(String(e.data)); },
    terminate: () => worker.terminate(),
  };
}

export class Engine {
  constructor(transport, { multiPV = 3, hash = 32 } = {}) {
    this.t = transport;
    this.listeners = [];
    this.queue = Promise.resolve();
    this.t.onLine((line) => {
      for (const l of [...this.listeners]) l(line);
    });
    this.ready = this._init(multiPV, hash);
  }

  _waitFor(pred) {
    return new Promise((resolve) => {
      const f = (line) => {
        if (pred(line)) {
          this.listeners = this.listeners.filter((x) => x !== f);
          resolve(line);
        }
      };
      this.listeners.push(f);
    });
  }

  async _init(multiPV, hash) {
    const ok = this._waitFor((l) => l.startsWith('uciok'));
    this.t.post('uci');
    await ok;
    this.t.post(`setoption name MultiPV value ${multiPV}`);
    this.t.post(`setoption name Hash value ${hash}`);
    const ready = this._waitFor((l) => l.startsWith('readyok'));
    this.t.post('isready');
    await ready;
  }

  /** Phân tích 1 thế cờ. Trả về [{move, score:{cp}|{mate}, pv:[uci...], depth}] theo góc nhìn bên tới lượt. */
  analyze(fen, depth) {
    const job = this.queue.then(() => this._analyze(fen, depth));
    this.queue = job.catch(() => {});
    return job;
  }

  async _analyze(fen, depth) {
    await this.ready;
    const lines = [];
    const onInfo = (line) => {
      if (!line.startsWith('info ') || !line.includes(' pv ')) return;
      if (/ (lowerbound|upperbound) /.test(line)) return;
      const t = line.trim().split(/\s+/);
      const get = (k) => t[t.indexOf(k) + 1];
      const mpv = t.includes('multipv') ? Number(get('multipv')) : 1;
      const si = t.indexOf('score');
      if (si < 0) return;
      const type = t[si + 1];
      const val = Number(t[si + 2]);
      const pv = t.slice(t.indexOf('pv') + 1);
      lines[mpv - 1] = {
        depth: Number(get('depth')),
        score: type === 'mate' ? { mate: val } : { cp: val },
        pv,
        move: pv[0],
      };
    };
    this.listeners.push(onInfo);
    const done = this._waitFor((l) => l.startsWith('bestmove'));
    this.t.post(`position fen ${fen}`);
    this.t.post(`go depth ${depth}`);
    await done;
    this.listeners = this.listeners.filter((x) => x !== onInfo);
    // Chỉ giữ các dòng của độ sâu cao nhất đã hoàn tất cho từng multipv
    return lines.filter(Boolean);
  }

  stop() { this.t.post('stop'); }

  newGame() {
    this.queue = this.queue.then(async () => {
      this.t.post('ucinewgame');
      const r = this._waitFor((l) => l.startsWith('readyok'));
      this.t.post('isready');
      await r;
    });
    return this.queue;
  }

  terminate() { this.t.terminate?.(); }
}
