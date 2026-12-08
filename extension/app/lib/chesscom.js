// Fetching games from chess.com.
// Fair-play safety: PGNs come only from the public archive API (api.chess.com), which contains ONLY FINISHED games.

const API = 'https://api.chess.com/pub/player';

export function parseGameUrl(text) {
  const m = String(text).match(/chess\.com\/(?:analysis\/)?game\/(?:(live|daily)\/)?(\d+)/i);
  return m ? { type: m[1] ? m[1].toLowerCase() : null, id: m[2] } : null;
}

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.json();
}

function monthKey(d) {
  return { y: d.getUTCFullYear(), m: String(d.getUTCMonth() + 1).padStart(2, '0') };
}

async function monthGames(username, y, m) {
  try {
    const data = await getJson(`${API}/${encodeURIComponent(username.toLowerCase())}/games/${y}/${m}`);
    return data.games || [];
  } catch {
    return [];
  }
}

/** Try to get both players' names + the game date (unofficial endpoint, may fail). */
async function fetchHeaders(type, id) {
  for (const t of type ? [type] : ['live', 'daily']) {
    try {
      const data = await getJson(`https://www.chess.com/callback/${t}/game/${id}`);
      const h = data?.game?.pgnHeaders;
      if (h) return { headers: h, finished: data.game.isFinished };
    } catch { /* try the other type */ }
  }
  return null;
}

/**
 * Find a game's PGN by URL. fallbackUser: saved username (used when player names can't be read).
 */
export async function fetchGameByUrl(url, fallbackUser) {
  const ref = parseGameUrl(url);
  if (!ref) throw new Error('This is not a chess.com game link.');

  const info = await fetchHeaders(ref.type, ref.id);
  if (info && info.finished === false) {
    throw new Error('This game is NOT FINISHED. Only finished games can be analyzed.');
  }

  const users = [];
  if (info?.headers?.White) users.push(info.headers.White);
  if (info?.headers?.Black) users.push(info.headers.Black);
  if (fallbackUser) users.push(fallbackUser);
  if (!users.length) {
    throw new Error('Could not identify the players. Enter your chess.com username in the box above, then try again.');
  }

  const months = [];
  const base = info?.headers?.Date ? new Date(info.headers.Date.replace(/\./g, '-') + 'T00:00:00Z') : new Date();
  const start = isNaN(base) ? new Date() : base;
  // archives are grouped by END date: try the start month, the next month, and (without a date) the previous 2 months
  const offsets = info?.headers?.Date ? [0, 1] : [0, -1, -2];
  for (const o of offsets) {
    const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + o, 1));
    if (d <= new Date()) months.push(monthKey(d));
  }

  for (const u of [...new Set(users.map((x) => x.toLowerCase()))]) {
    for (const { y, m } of months) {
      const games = await monthGames(u, y, m);
      const g = games.find((x) => x.url && x.url.endsWith('/' + ref.id));
      if (g) return validate(g);
    }
  }
  throw new Error('Game not found in the chess.com archive. It may not be finished yet, or the archive has not updated (usually a few minutes behind). Please try again later.');
}

function validate(g) {
  if (g.rules && g.rules !== 'chess') throw new Error(`Variant "${g.rules}" is not supported (standard chess only).`);
  if (!g.pgn) throw new Error('The game has no PGN.');
  if (/\[Result "\*"\]/.test(g.pgn)) throw new Error('The game is not finished.');
  return g;
}

/** A user's recent (finished) games. */
export async function fetchRecentGames(username, limit = 40) {
  const data = await getJson(`${API}/${encodeURIComponent(username.toLowerCase())}/games/archives`);
  const archives = (data.archives || []).slice().reverse();
  const out = [];
  for (const a of archives) {
    const d = await getJson(a);
    out.push(...(d.games || []).filter((g) => (g.rules || 'chess') === 'chess'));
    if (out.length >= limit) break;
  }
  out.sort((a, b) => b.end_time - a.end_time);
  return out.slice(0, limit);
}
