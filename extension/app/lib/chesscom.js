// Lấy ván đấu từ chess.com.
// An toàn fair-play: PGN chỉ được lấy từ API archive công khai (api.chess.com), nơi CHỈ chứa ván ĐÃ KẾT THÚC.

const API = 'https://api.chess.com/pub/player';

export function parseGameUrl(text) {
  const m = String(text).match(/chess\.com\/(?:analysis\/)?game\/(?:(live|daily)\/)?(\d+)/i);
  return m ? { type: m[1] ? m[1].toLowerCase() : null, id: m[2] } : null;
}

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} khi gọi ${url}`);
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

/** Thử lấy tên 2 người chơi + ngày của ván (endpoint không chính thức, có thể thất bại). */
async function fetchHeaders(type, id) {
  for (const t of type ? [type] : ['live', 'daily']) {
    try {
      const data = await getJson(`https://www.chess.com/callback/${t}/game/${id}`);
      const h = data?.game?.pgnHeaders;
      if (h) return { headers: h, finished: data.game.isFinished };
    } catch { /* thử loại khác */ }
  }
  return null;
}

/**
 * Tìm PGN của ván theo URL. fallbackUser: username đã lưu (dùng khi không đọc được tên người chơi).
 */
export async function fetchGameByUrl(url, fallbackUser) {
  const ref = parseGameUrl(url);
  if (!ref) throw new Error('Link không phải ván đấu chess.com.');

  const info = await fetchHeaders(ref.type, ref.id);
  if (info && info.finished === false) {
    throw new Error('Ván này CHƯA KẾT THÚC. Công cụ chỉ phân tích ván đã chơi xong.');
  }

  const users = [];
  if (info?.headers?.White) users.push(info.headers.White);
  if (info?.headers?.Black) users.push(info.headers.Black);
  if (fallbackUser) users.push(fallbackUser);
  if (!users.length) {
    throw new Error('Không xác định được người chơi. Hãy nhập username chess.com của bạn ở ô phía trên rồi thử lại.');
  }

  const months = [];
  const base = info?.headers?.Date ? new Date(info.headers.Date.replace(/\./g, '-') + 'T00:00:00Z') : new Date();
  const start = isNaN(base) ? new Date() : base;
  // archive xếp theo ngày KẾT THÚC: thử tháng bắt đầu, tháng sau, và (nếu không có ngày) 2 tháng trước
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
  throw new Error('Không tìm thấy ván trong archive của chess.com. Có thể ván chưa kết thúc, hoặc archive chưa cập nhật (thường chậm vài phút). Hãy thử lại sau.');
}

function validate(g) {
  if (g.rules && g.rules !== 'chess') throw new Error(`Biến thể "${g.rules}" chưa được hỗ trợ (chỉ cờ vua tiêu chuẩn).`);
  if (!g.pgn) throw new Error('Ván không có PGN.');
  if (/\[Result "\*"\]/.test(g.pgn)) throw new Error('Ván chưa kết thúc.');
  return g;
}

/** Danh sách ván gần đây (đã kết thúc) của username. */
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
