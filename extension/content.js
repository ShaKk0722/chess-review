// Runs on chess.com: ONLY adds an "Analyze" button on game pages.
// No engine, no board reading, no page changes. Checking that the game is finished
// and the analysis itself both happen in the extension's own tab.
(() => {
  const GAME_RE = /^\/(?:analysis\/)?game\/(?:(?:live|daily)\/)?\d+/;
  let btn = null;

  function ensureButton() {
    const onGame = GAME_RE.test(location.pathname);
    if (onGame && !btn) {
      btn = document.createElement('button');
      btn.id = 'cra-analyze-btn';
      btn.type = 'button';
      btn.textContent = '♞ Analyze';
      btn.title = 'Open Stockfish analysis in a new tab (finished games only)';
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
  // chess.com is a SPA: the URL changes without a page reload
  let last = location.href;
  setInterval(() => {
    if (location.href !== last) { last = location.href; ensureButton(); }
  }, 1000);
})();
