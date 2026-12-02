# Modern Local File Directory (`local-filebrowser`)

Zero-FOUC `file:///` directory manager with a virtualized list, image thumbnail grid view, multi-term search with live highlighting, recursive subfolder search, PDF.js split preview, and Monaco Editor.

## Features

- **Virtualized Directory List & Thumbnail Grid:** Smooth browsing across large local folders with light/dark theme support and recency heatmaps.
- **Live Multi-Term & Recursive Search:** Space-separated terms with match highlighting and recursive subfolder indexing.
- **Split Previews:** Built-in PDF.js preview and Monaco Editor for code/text files, plus media previews.
- **Keyboard Navigation:**
  - `ArrowUp` / `ArrowDown` or `k` / `j` (and `ArrowLeft` / `ArrowRight` in thumbnail grid): Move selection
  - `/`: Focus search
  - `Enter`: Open directory / preview file (`Ctrl+Enter` or `Shift+Enter` to navigate directly)
  - `Space` / `p`: Toggle preview
  - `Backspace`: Parent directory (`../`)
  - `c`: Copy local file path
  - `h`: Toggle hidden/junk files
  - `s`: Toggle recursive subfolder search
  - `v`: Toggle list / thumbnail grid view
  - `i`: Toggle images-only filter in thumbnail grid view
  - `Esc`: Close preview drawer or clear search

## Setup Note

Because this script runs on `file:///*`, you must enable **"Allow access to file URLs"** for Violentmonkey or Tampermonkey in your browser's extension settings (`chrome://extensions` / `edge://extensions`).

## Install & Auto-Updates

Requires a userscript manager such as [Violentmonkey](https://violentmonkey.github.io/) or [Tampermonkey](https://www.tampermonkey.net/).

- **Install / Update:** [`local-filebrowser.user.js`](https://raw.githubusercontent.com/timlai0/local-filebrowser/main/local-filebrowser.user.js)
