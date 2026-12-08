// Chạy trên chess.com: CHỈ thêm một nút "Phân tích" ở trang ván đấu.
// Không có engine, không đọc bàn cờ, không can thiệp trang. Việc kiểm tra ván đã kết thúc
// và phân tích đều diễn ra ở tab riêng của extension.
(() => {
  const GAME_RE = /^\/(?:analysis\/)?game\/(?:(?:live|daily)\/)?\d+/;
  let btn = null;

  function ensureButton() {
    const onGame = GAME_RE.test(location.pathname);
    if (onGame && !btn) {
      btn = document.createElement('button');
      btn.id = 'cra-analyze-btn';
      btn.type = 'button';
      btn.textContent = '♞ Phân tích';
      btn.title = 'Mở phân tích Stockfish ở tab mới (chỉ ván đã kết thúc)';
      btn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'analyze', url: location.href });
      });
      document.body.append(btn);
    } else if (!onGame && btn) {
      btn.remove();
      btn = null;
    }
  }

  ensureButton();
  // chess.com là SPA: URL đổi mà không tải lại trang
  let last = location.href;
  setInterval(() => {
    if (location.href !== last) { last = location.href; ensureButton(); }
  }, 1000);
})();
