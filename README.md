# Chess Game Review

A free, unlimited game review for your chess.com games, powered by Stockfish 19 running locally in your browser.

**Web version:** https://shakk0722.github.io/chess-review/ (no install needed, works on mobile too)

- Every move is classified as Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Miss or Blunder.
- The best move you should have played (green arrow) and the top 3 engine lines for every position.
- Accuracy for both players, an eval bar, an advantage graph and the opening name.
- **Explore variations**: move the pieces to try your own ideas from any position. Every move you try is analyzed and classified too, and variations can be nested, promoted, deleted and exported as PGN.

There is also a Chrome extension that adds an **♞ Analyze** button to chess.com game pages.

## Using the web version

1. Open the link above.
2. Enter your chess.com username and click **Load** to see your recent finished games.
3. Click a game to analyze it. You can also paste a chess.com game link or a PGN.

## Installing the extension

1. Get the `extension` folder: clone this repo, or download the zip (see [Sharing the extension](#sharing-the-extension)) and extract it.
2. Open `chrome://extensions` in Chrome (Edge and Brave work too).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the `extension` folder.
5. Optional: pin the extension. Its toolbar icon opens the analysis page at any time.

Then open a **finished** game on chess.com and click **♞ Analyze** in the bottom-right corner. The review opens in a new tab.

## Tips

- Keys: `←` `→` step through moves, `↑` `↓` switch between variations, `Home` / `End` jump to the start or end of the line, `F` flips the board, `Delete` removes the current variation move.
- Hover a suggested line to see its arrow on the board. Click any move in a suggested line to play the line up to that move.
- Drag a piece, or click it and then click the target square, to start a variation. **Try it** plays the best move you missed.
- In the move list toolbar: **Promote** moves a variation one level up, **Make main line** makes it the main line, **Delete** removes it (moves from the actual game can't be deleted), and **Copy PGN** / **⤓ PGN** export everything, variations included.
- The summary, accuracy and graph always describe the game as it was played, not your variations.
- **Depth**: 14 is the default. 16–18 is more accurate but slower (about 1–3 minutes per game).

## Fair play

- The extension's script on chess.com **only adds a button**. There is no engine on chess.com pages, it doesn't read the board, and it doesn't change the page.
- Games are fetched only from chess.com's **public archive** (`api.chess.com`), which contains **finished games only**. Games in progress are rejected.
- **Never** use an analysis tool while you are playing. That is cheating, and chess.com will close your account.

## Notes

- chess.com's classification formula is not public. This tool approximates it from the drop in win probability after each move, so labels and accuracy are **close to chess.com's but not identical**. When chess.com's own accuracy is available, it is shown next to ours for comparison.
- A game you just finished can take a few minutes to appear in the archive. If you see "Game not found", wait a bit and try again.
- In the web version, a pasted game link needs your username once (the page then remembers it). The extension doesn't need it.
- After changing the code, click the reload button (↻) for the extension in `chrome://extensions`.

## Deployment

The `extension/app` folder is a static site. [.github/workflows/pages.yml](.github/workflows/pages.yml) publishes it to GitHub Pages on every push to `main`.

## Sharing the extension

```powershell
powershell -ExecutionPolicy Bypass -File scripts/pack-extension.ps1
```

This creates `dist/chess-review-extension-<version>.zip`. Your friends extract it and follow [Installing the extension](#installing-the-extension). Bump `version` in [extension/manifest.json](extension/manifest.json) before packing a new release.

## Project structure

```
extension/
  manifest.json        Extension config (Manifest V3)
  content.js/.css      The "Analyze" button on chess.com
  background.js        Opens the analysis tab
  app/                 The analysis page (also the web version)
    index.html, app.js, app.css
    lib/engine.js      UCI communication with Stockfish
    lib/classify.js    Move classification, accuracy, sacrifice detection
    lib/chesscom.js    Fetching games from the chess.com API
    lib/board.js       Board, arrows, drag-and-drop / click-to-move
    lib/tree.js        Move tree (variations), PGN export
    lib/openings.js    Opening data (lichess-org/chess-openings, CC0)
    lib/chess.js       chess.js (BSD-2-Clause)
    stockfish/         Stockfish 19 lite WASM (GPLv3)
    pieces/            cburnett piece set (CC BY-SA 3.0)
scripts/
  pack-extension.ps1   Builds the zip to share with friends
```

## License

GPLv3 (see [LICENSE](LICENSE)), because the project bundles Stockfish. Third-party components keep their own licenses, listed above.
