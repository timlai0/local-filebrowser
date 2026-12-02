// ==UserScript==
// @name         Modern Local File Directory (Monaco + PDF Annotate + Deep Search + Thumb View)
// @namespace    http://tampermonkey.net/
// @version      11.1
// @description  Zero-FOUC file:// directory manager: High-performance virtualized DOM, Image Thumbnail Grid View, space-separated multi-term search with live highlighting, recursive subfolder search, PDF.js split preview, and Monaco Editor.
// @author       timlai0
// @match        file:///*
// @homepageURL  https://github.com/timlai0/local-filebrowser
// @supportURL   https://github.com/timlai0/local-filebrowser/issues
// @updateURL    https://raw.githubusercontent.com/timlai0/local-filebrowser/main/local-filebrowser.user.js
// @downloadURL  https://raw.githubusercontent.com/timlai0/local-filebrowser/main/local-filebrowser.user.js
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      *
// ==/UserScript==

(function() {
    'use strict';

    // 0. STRICT GUARD: Never run on direct file tabs (.pdf, .html, .md, etc.)
    const rawPathname = decodeURIComponent(window.location.pathname);
    if (!rawPathname.endsWith('/') && /\.[a-z0-9]{1,10}$/i.test(rawPathname)) {
        return;
    }

    const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

    // Pre-compiled regular expressions & collator for high performance across large directories
    const DATE_REGEX = /(\d{2})\.(\d{2})\.(\d{2,4}),?\s+(\d{2}):(\d{2}):(\d{2})/;
    const SIZE_REGEX = /([\d.]+)\s*(B|kB|KB|MB|GB|TB)/i;
    const SB_JUNK_REGEX = /\.sb-[a-z0-9]+-[a-z0-9]+$/i;
    const ADD_ROW_REGEX = /addRow\(\s*("(?:[^"\\]|\\.)*")\s*,\s*("(?:[^"\\]|\\.)*")\s*,\s*(1|0|true|false)\s*,\s*(-?\d+)\s*,\s*("(?:[^"\\]|\\.)*")\s*,\s*(-?\d+)\s*,\s*("(?:[^"\\]|\\.)*")\s*\)/g;
    const REGEXP_ESCAPE_RE = /[.*+?^${}()|[\]\\]/g;
    const NATURAL_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

    // 1. Inject CSS on <html> (only for folder views)
    const css = `
        :root {
            --bg-color: #ffffff;
            --text-color: #24292f;
            --muted-color: #57606a;
            --link-color: #0969da;
            --border-color: #d0d7de;
            --hover-bg: #f6f8fa;
            --active-row-bg: #ddf4ff;
            --active-row-border: #0969da;
            --head-bg: #f6f8fa;
            --input-bg: #ffffff;
            --sort-active-bg: #eef1f4;
            --drawer-bg: #ffffff;
            --btn-bg: #ffffff;
            --btn-hover-bg: #f3f4f6;
            --thumb-card-bg: #ffffff;
            --thumb-media-bg: #f0f3f6;

            /* Search Highlight (Light) */
            --hl-bg: rgba(255, 212, 0, 0.45);
            --hl-fg: #1f2328;
            --hl-border: rgba(180, 130, 0, 0.45);

            /* Heatmap Tiers (Light) */
            --heat-1-fg: #cf222e;
            --heat-1-bg: rgba(207, 34, 46, 0.14);
            --heat-2-fg: #e16f24;
            --heat-2-bg: rgba(225, 111, 36, 0.10);
            --heat-3-fg: #9a6700;
            --heat-4-fg: #57606a;
            --heat-old-fg: #8c959f;

            /* Thumbnail sizing defaults */
            --thumb-min-w: 195px;
            --thumb-img-h: 150px;
            --thumb-fit: cover;
        }

        @media (prefers-color-scheme: dark) {
            :root {
                --bg-color: #0d1117;
                --text-color: #c9d1d9;
                --muted-color: #8b949e;
                --link-color: #58a6ff;
                --border-color: #30363d;
                --hover-bg: #161b22;
                --active-row-bg: rgba(56, 139, 253, 0.15);
                --active-row-border: #58a6ff;
                --head-bg: #161b22;
                --input-bg: #0d1117;
                --sort-active-bg: #1f242c;
                --drawer-bg: #161b22;
                --btn-bg: #21262d;
                --btn-hover-bg: #30363d;
                --thumb-card-bg: #161b22;
                --thumb-media-bg: #090d13;

                /* Search Highlight (Dark) */
                --hl-bg: rgba(227, 179, 65, 0.32);
                --hl-fg: #fff8c5;
                --hl-border: rgba(227, 179, 65, 0.65);

                /* Heatmap Tiers (Dark) */
                --heat-1-fg: #ff4444;
                --heat-1-bg: rgba(255, 68, 68, 0.18);
                --heat-2-fg: #ff8844;
                --heat-2-bg: rgba(255, 136, 68, 0.10);
                --heat-3-fg: #e3b341;
                --heat-4-fg: #8b949e;
                --heat-old-fg: #484f58;
            }
        }

        html {
            background-color: var(--bg-color) !important;
            color: var(--text-color) !important;
            font-family: 'JetBrains Mono', Consolas, 'Courier New', monospace;
        }

        html:not(.userscript-ready) body {
            display: none !important;
        }

        body {
            font-family: 'JetBrains Mono', Consolas, 'Courier New', monospace;
            background-color: var(--bg-color) !important;
            color: var(--text-color) !important;
            max-width: 1400px;
            margin: 0 auto;
            padding: 10px 14px 45px 14px;
        }

        body.drawer-open {
            padding-right: 50%;
        }

        h1, #parentDirLinkBox {
            display: none !important;
        }

        /* Breadcrumb Header */
        #custom-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            flex-wrap: wrap;
            gap: 8px;
            border-bottom: 1px solid var(--border-color);
            padding-bottom: 8px;
            margin-bottom: 10px;
        }

        .breadcrumbs {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 2px;
            font-size: 0.95rem;
        }

        .breadcrumbs a {
            display: inline-block;
            padding: 2px 5px;
            border-radius: 4px;
            color: var(--muted-color) !important;
            text-decoration: none;
        }

        .breadcrumbs a:hover {
            background-color: var(--hover-bg);
            color: var(--link-color) !important;
            text-decoration: none;
        }

        .breadcrumbs .crumb-current {
            font-weight: 700;
            color: var(--text-color) !important;
            padding: 2px 5px;
        }

        .breadcrumbs .crumb-sep {
            color: var(--muted-color);
            opacity: 0.5;
            user-select: none;
        }

        /* Toolbar */
        #toolbar {
            display: flex;
            align-items: center;
            gap: 8px;
            margin-bottom: 8px;
            flex-wrap: wrap;
        }

        #file-filter {
            flex: 1;
            min-width: 220px;
            max-width: 420px;
            padding: 5px 10px;
            font-family: inherit;
            font-size: 0.82rem;
            background-color: var(--input-bg);
            color: var(--text-color);
            border: 1px solid var(--border-color);
            border-radius: 4px;
            outline: none;
        }

        #file-filter:focus {
            border-color: var(--link-color);
            box-shadow: 0 0 0 2px rgba(88, 166, 255, 0.2);
        }

        .tool-btn {
            padding: 4px 10px;
            font-family: inherit;
            font-size: 0.76rem;
            background-color: var(--btn-bg);
            color: var(--text-color);
            border: 1px solid var(--border-color);
            border-radius: 4px;
            cursor: pointer;
            user-select: none;
            display: inline-flex;
            align-items: center;
            gap: 5px;
            text-decoration: none;
        }

        .tool-btn:hover {
            background-color: var(--btn-hover-bg);
            border-color: var(--link-color);
            color: var(--link-color);
        }

        .tool-btn.active {
            background-color: var(--active-row-bg);
            border-color: var(--link-color);
            color: var(--link-color);
            font-weight: 600;
        }

        #thumb-controls {
            display: none;
            align-items: center;
            gap: 6px;
            flex-wrap: wrap;
        }

        #thumb-controls.visible {
            display: inline-flex;
        }

        #sub-search-status {
            font-size: 0.73rem;
            color: var(--muted-color);
        }

        .kbd-hint {
            font-size: 0.72rem;
            color: var(--muted-color);
            margin-left: auto;
        }

        .kbd-hint kbd {
            background: var(--head-bg);
            border: 1px solid var(--border-color);
            border-radius: 3px;
            padding: 1px 4px;
            font-size: 0.7rem;
        }

        /* Clean Table Layout */
        table.main-dir-table {
            width: 100%;
            border-collapse: collapse;
            table-layout: auto;
            font-size: 0.83rem;
        }

        table.main-dir-table.hidden-view {
            display: none !important;
        }

        table.main-dir-table tbody tr {
            content-visibility: auto;
            contain-intrinsic-size: auto 33px;
        }

        table.main-dir-table th,
        table.main-dir-table td {
            padding: 5px 10px;
            border-bottom: 1px solid var(--border-color);
            vertical-align: middle;
            box-sizing: border-box;
        }

        table.main-dir-table th:nth-child(1),
        table.main-dir-table td:nth-child(1) {
            width: 100%;
            text-align: left;
        }

        table.main-dir-table th:nth-child(2),
        table.main-dir-table td:nth-child(2) {
            white-space: nowrap;
            text-align: right !important;
            padding-right: 20px;
        }

        table.main-dir-table th:nth-child(3),
        table.main-dir-table td:nth-child(3) {
            white-space: nowrap;
            text-align: left !important;
        }

        .name-cell-wrap {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
        }

        table.main-dir-table th {
            background-color: var(--head-bg);
            font-weight: 600;
            color: var(--muted-color);
            position: sticky;
            top: 0;
            z-index: 10;
            cursor: pointer;
            user-select: none;
            border-bottom: 2px solid var(--border-color);
        }

        table.main-dir-table th:hover {
            color: var(--text-color);
            background-color: var(--sort-active-bg);
        }

        table.main-dir-table th.sort-asc,
        table.main-dir-table th.sort-desc {
            color: var(--link-color) !important;
            background-color: var(--sort-active-bg);
            border-bottom: 2px solid var(--link-color);
        }

        table.main-dir-table th.sort-asc::after { content: ' ▲'; font-size: 0.7rem; }
        table.main-dir-table th.sort-desc::after { content: ' ▼'; font-size: 0.7rem; }

        table.main-dir-table tr:hover td {
            background-color: var(--hover-bg);
        }

        table.main-dir-table tr.kb-selected td {
            background-color: var(--active-row-bg) !important;
        }

        table.main-dir-table tr.kb-selected td:first-child {
            box-shadow: inset 3px 0 0 var(--active-row-border);
        }

        table.main-dir-table td a.file-entry-link {
            color: var(--link-color) !important;
            text-decoration: none;
            background-image: none !important;
            padding-left: 0 !important;
            display: inline-flex;
            align-items: center;
            gap: 8px;
            word-break: break-all;
        }

        table.main-dir-table td a.file-entry-link:hover {
            text-decoration: underline;
        }

        .subpath-prefix {
            color: var(--muted-color);
            font-weight: 400;
            opacity: 0.85;
        }

        /* Search Match Highlighting */
        mark.search-hl {
            background-color: var(--hl-bg);
            color: var(--hl-fg);
            box-shadow: 0 0 0 1px var(--hl-border);
            border-radius: 2px;
            padding: 0 1px;
            font-weight: 700;
        }

        /* Extension & Folder Badges */
        .ext-badge {
            font-size: 0.65rem;
            font-weight: 700;
            padding: 1px 5px;
            border-radius: 3px;
            text-transform: uppercase;
            letter-spacing: 0.03em;
            display: inline-block;
            min-width: 36px;
            text-align: center;
            flex-shrink: 0;
        }

        .ext-dir  { background: rgba(88, 166, 255, 0.15); color: #58a6ff; }
        .ext-pdf  { background: rgba(248, 81, 73, 0.16); color: #f85149; }
        .ext-img  { background: rgba(219, 97, 162, 0.16); color: #db61a2; }
        .ext-xls  { background: rgba(63, 185, 80, 0.16); color: #3fb950; }
        .ext-csv  { background: rgba(57, 197, 207, 0.16); color: #39c5cf; }
        .ext-md   { background: rgba(163, 113, 247, 0.16); color: #a371f7; }
        .ext-code { background: rgba(210, 153, 34, 0.16); color: #d29922; }
        .ext-misc { background: rgba(139, 148, 158, 0.15); color: var(--muted-color); }

        /* Row Action Buttons */
        .row-actions {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            visibility: hidden;
            flex-shrink: 0;
        }

        table.main-dir-table tr:hover .row-actions,
        table.main-dir-table tr.kb-selected .row-actions {
            visibility: visible;
        }

        .action-btn {
            appearance: none;
            background-color: var(--btn-bg);
            border: 1px solid var(--border-color);
            color: var(--muted-color);
            border-radius: 4px;
            padding: 2px 8px;
            font-family: inherit;
            font-size: 0.7rem;
            font-weight: 500;
            line-height: 1.35;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 4px;
            white-space: nowrap;
            box-sizing: border-box;
        }

        .action-btn:hover {
            background-color: var(--btn-hover-bg);
            color: var(--link-color);
            border-color: var(--link-color);
        }

        .action-btn.annotate-btn {
            color: var(--heat-1-fg);
            border-color: rgba(207, 34, 46, 0.35);
            background-color: rgba(207, 34, 46, 0.05);
        }

        .action-btn.annotate-btn:hover {
            background-color: var(--heat-1-bg);
            border-color: var(--heat-1-fg);
            color: var(--heat-1-fg);
        }

        /* Date Badges & Heatmap Classes */
        .date-cell-wrap {
            display: inline-flex;
            align-items: center;
            gap: 8px;
        }

        .date-badge {
            display: inline-block;
            padding: 1px 6px;
            border-radius: 4px;
        }

        .date-badge.heat-tier-1 {
            color: var(--heat-1-fg);
            background-color: var(--heat-1-bg);
            font-weight: 700;
        }

        .date-badge.heat-tier-2 {
            color: var(--heat-2-fg);
            background-color: var(--heat-2-bg);
            font-weight: 600;
        }

        .date-badge.heat-tier-3 {
            color: var(--heat-3-fg);
            font-weight: 500;
        }

        .date-badge.heat-tier-4 {
            color: var(--heat-4-fg);
        }

        .date-badge.heat-tier-old {
            color: var(--heat-old-fg);
        }

        .rel-time {
            font-size: 0.72rem;
            color: var(--muted-color);
            opacity: 0.85;
            min-width: 55px;
        }

        /* Image Thumbnail Grid View */
        #thumb-grid {
            display: none;
            grid-template-columns: repeat(auto-fill, minmax(var(--thumb-min-w), 1fr));
            gap: 12px;
            padding: 4px 0 24px 0;
        }

        #thumb-grid.active {
            display: grid;
        }

        .thumb-card {
            background-color: var(--thumb-card-bg);
            border: 1px solid var(--border-color);
            border-radius: 6px;
            overflow: hidden;
            display: flex;
            flex-direction: column;
            position: relative;
            transition: border-color 0.12s ease, box-shadow 0.12s ease, transform 0.12s ease;
            cursor: pointer;
            text-decoration: none;
            color: inherit;
        }

        .thumb-card:hover {
            border-color: var(--link-color);
            background-color: var(--hover-bg);
        }

        .thumb-card.kb-selected {
            border-color: var(--active-row-border);
            background-color: var(--active-row-bg);
            box-shadow: 0 0 0 2px var(--active-row-border);
        }

        .thumb-media {
            width: 100%;
            height: var(--thumb-img-h);
            background-color: var(--thumb-media-bg);
            background-image:
                linear-gradient(45deg, rgba(128, 128, 128, 0.06) 25%, transparent 25%),
                linear-gradient(-45deg, rgba(128, 128, 128, 0.06) 25%, transparent 25%),
                linear-gradient(45deg, transparent 75%, rgba(128, 128, 128, 0.06) 75%),
                linear-gradient(-45deg, transparent 75%, rgba(128, 128, 128, 0.06) 75%);
            background-size: 16px 16px;
            background-position: 0 0, 0 8px, 8px -8px, -8px 0;
            display: flex;
            align-items: center;
            justify-content: center;
            position: relative;
            overflow: hidden;
            border-bottom: 1px solid var(--border-color);
        }

        .thumb-media img {
            width: 100%;
            height: 100%;
            object-fit: var(--thumb-fit);
            display: block;
            opacity: 0;
            transition: opacity 0.18s ease;
        }

        .thumb-media img.loaded {
            opacity: 1;
        }

        .thumb-placeholder {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 6px;
            color: var(--muted-color);
            user-select: none;
        }

        .thumb-placeholder-icon {
            font-size: 2rem;
            line-height: 1;
            opacity: 0.75;
        }

        .thumb-res-pill {
            position: absolute;
            bottom: 5px;
            right: 6px;
            background: rgba(13, 17, 23, 0.75);
            color: #e6edf3;
            font-size: 0.64rem;
            padding: 1px 5px;
            border-radius: 3px;
            pointer-events: none;
            backdrop-filter: blur(2px);
        }

        .thumb-overlay-actions {
            position: absolute;
            top: 6px;
            right: 6px;
            display: flex;
            gap: 4px;
            opacity: 0;
            transition: opacity 0.12s ease;
            z-index: 2;
        }

        .thumb-card:hover .thumb-overlay-actions,
        .thumb-card.kb-selected .thumb-overlay-actions {
            opacity: 1;
        }

        .thumb-overlay-actions .action-btn {
            background-color: var(--drawer-bg);
            box-shadow: 0 2px 6px rgba(0, 0, 0, 0.28);
            padding: 2px 6px;
            font-size: 0.68rem;
        }

        .thumb-meta {
            padding: 7px 9px;
            display: flex;
            flex-direction: column;
            gap: 4px;
            flex: 1;
            justify-content: space-between;
        }

        .thumb-title {
            font-size: 0.76rem;
            color: var(--link-color);
            font-weight: 500;
            line-height: 1.3;
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            overflow: hidden;
            word-break: break-all;
        }

        .thumb-submeta {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
            font-size: 0.68rem;
            color: var(--muted-color);
            margin-top: 2px;
        }

        .thumb-empty {
            grid-column: 1 / -1;
            padding: 36px 16px;
            text-align: center;
            color: var(--muted-color);
            border: 1px dashed var(--border-color);
            border-radius: 6px;
            font-size: 0.85rem;
        }

        /* Sticky Footer */
        #status-footer {
            position: fixed;
            bottom: 0;
            left: 0;
            right: 0;
            background-color: var(--head-bg);
            border-top: 1px solid var(--border-color);
            padding: 5px 16px;
            font-size: 0.75rem;
            color: var(--muted-color);
            display: flex;
            justify-content: space-between;
            z-index: 60;
        }

        /* Quick Look Drawer */
        #preview-drawer {
            position: fixed;
            top: 0;
            right: 0;
            bottom: 27px;
            width: 50%;
            min-width: 420px;
            max-width: 900px;
            background-color: var(--drawer-bg);
            border-left: 1px solid var(--border-color);
            box-shadow: -6px 0 24px rgba(0, 0, 0, 0.25);
            z-index: 50;
            display: none;
            flex-direction: column;
        }

        #preview-drawer.open {
            display: flex;
        }

        #preview-header {
            padding: 6px 12px;
            background-color: var(--head-bg);
            border-bottom: 1px solid var(--border-color);
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 8px;
            font-size: 0.8rem;
            font-weight: 600;
        }

        #preview-title {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        #preview-controls {
            display: flex;
            align-items: center;
            gap: 6px;
            flex-shrink: 0;
        }

        #pdf-annotate-banner {
            display: none;
            background: var(--heat-1-bg);
            border-bottom: 1px solid var(--border-color);
            padding: 6px 12px;
            font-size: 0.74rem;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
        }

        #preview-body {
            flex: 1;
            position: relative;
            overflow: hidden;
            display: flex;
            flex-direction: column;
        }

        #monaco-container {
            width: 100%;
            height: 100%;
            flex: 1;
            display: none;
        }

        #custom-preview-container {
            width: 100%;
            height: 100%;
            flex: 1;
            overflow: auto;
            display: none;
        }

        /* PDF.js Canvas Container */
        .pdf-canvas-list {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 12px;
            padding: 14px;
            background: #2b2b2b;
            min-height: 100%;
        }

        .pdf-canvas-list canvas {
            max-width: 100%;
            height: auto !important;
            box-shadow: 0 4px 14px rgba(0, 0, 0, 0.4);
            border-radius: 2px;
            background: #fff;
        }

        #custom-preview-container .img-wrap {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            min-height: 100%;
            padding: 16px;
            box-sizing: border-box;
            gap: 10px;
        }

        #custom-preview-container .img-wrap.zoomed {
            align-items: flex-start;
            justify-content: flex-start;
        }

        #custom-preview-container img {
            max-width: 100%;
            max-height: calc(100vh - 110px);
            object-fit: contain;
            border-radius: 4px;
            cursor: zoom-in;
        }

        #custom-preview-container .img-wrap.zoomed img {
            max-width: none;
            max-height: none;
            cursor: zoom-out;
        }

        .img-meta-bar {
            font-size: 0.72rem;
            color: var(--muted-color);
            background: var(--head-bg);
            border: 1px solid var(--border-color);
            border-radius: 4px;
            padding: 3px 10px;
        }

        .csv-preview-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 0.75rem;
        }

        .csv-preview-table th,
        .csv-preview-table td {
            padding: 4px 8px;
            border: 1px solid var(--border-color);
            white-space: nowrap;
        }

        .csv-preview-table th {
            background-color: var(--head-bg);
            position: sticky;
            top: 0;
        }
    `;

    const style = document.createElement('style');
    style.textContent = css;
    document.documentElement.appendChild(style);

    const fontLink = document.createElement('link');
    fontLink.rel = 'stylesheet';
    fontLink.href = 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&display=optional';
    document.documentElement.appendChild(fontLink);

    // Format Tab Title
    const pathParts = rawPathname.split('/').filter(p => p.length > 0);
    let formattedTitle = '';
    if (pathParts.length > 0) {
        const currentFolder = pathParts[pathParts.length - 1];
        formattedTitle = currentFolder;
        if (pathParts.length >= 3) {
            formattedTitle = `${currentFolder} (..${pathParts[pathParts.length - 2].toLowerCase()}/${pathParts[pathParts.length - 3].toLowerCase()}/)`;
        } else if (pathParts.length === 2) {
            formattedTitle = `${currentFolder} (..${pathParts[0].toLowerCase()}/)`;
        }
        document.title = formattedTitle;
    }

    const TEXT_EXTS = new Set([
        'md', 'markdown', 'txt', 'csv', 'tsv', 'json', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx',
        'py', 'sql', 'vba', 'bas', 'cls', 'frm', 'xml', 'html', 'htm', 'css', 'scss', 'less',
        'yml', 'yaml', 'ini', 'cfg', 'conf', 'log', 'sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd',
        'r', 'tex', 'bib', 'java', 'c', 'cpp', 'h', 'hpp', 'cs', 'go', 'rs', 'php', 'rb', 'lua',
        'env', 'gitignore', 'dockerfile', 'makefile', 'toml'
    ]);
    const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif', 'jfif', 'apng']);
    const PDF_EXTS = new Set(['pdf']);

    const MONACO_LANG_MAP = {
        'md': 'markdown', 'markdown': 'markdown',
        'js': 'javascript', 'mjs': 'javascript', 'cjs': 'javascript', 'jsx': 'javascript',
        'ts': 'typescript', 'tsx': 'typescript',
        'py': 'python', 'sql': 'sql',
        'vba': 'vb', 'bas': 'vb', 'cls': 'vb', 'frm': 'vb',
        'json': 'json', 'xml': 'xml', 'html': 'html', 'htm': 'html',
        'css': 'css', 'scss': 'scss', 'less': 'less',
        'yml': 'yaml', 'yaml': 'yaml', 'sh': 'shell', 'bash': 'shell',
        'ps1': 'powershell', 'bat': 'bat', 'cmd': 'bat',
        'c': 'c', 'cpp': 'cpp', 'h': 'cpp', 'cs': 'csharp', 'java': 'java',
        'go': 'go', 'rs': 'rust', 'php': 'php', 'rb': 'ruby', 'r': 'r',
        'ini': 'ini', 'toml': 'ini', 'cfg': 'ini'
    };

    // Directories skipped during recursive subfolder crawling for speed
    const IGNORED_SUBDIRS = new Set([
        '.git', 'node_modules', '__pycache__', '.venv', 'venv', 'env',
        '.idea', '.vscode', 'dist', 'build', 'target', '$recycle.bin', 'system volume information'
    ]);

    function escapeRegExp(str) {
        return str.replace(REGEXP_ESCAPE_RE, '\\$&');
    }

    /**
     * Builds a combined RegExp that matches any of the active search terms
     * (sorted longest-first so overlapping terms match greedily).
     */
    function buildHighlightRegex(terms) {
        if (!terms || terms.length === 0) return null;
        const uniqueSorted = [...new Set(terms)].sort((a, b) => b.length - a.length);
        const pattern = uniqueSorted.map(escapeRegExp).join('|');
        return pattern ? new RegExp(`(${pattern})`, 'gi') : null;
    }

    /**
     * Safely populates a DOM container with plain text and `<mark class="search-hl">` elements
     * without using innerHTML. Uses a DocumentFragment to minimize reflows.
     */
    function renderHighlightedText(container, text, regex) {
        if (!container) return;
        if (!regex || !text) {
            if (container.textContent !== (text || '')) {
                container.textContent = text || '';
            }
            return;
        }
        const frag = document.createDocumentFragment();
        let lastIndex = 0;
        regex.lastIndex = 0;
        let match;
        while ((match = regex.exec(text)) !== null) {
            if (match.index > lastIndex) {
                frag.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
            }
            const mark = document.createElement('mark');
            mark.className = 'search-hl';
            mark.textContent = match[0];
            frag.appendChild(mark);
            lastIndex = match.index + match[0].length;
            if (match[0].length === 0) regex.lastIndex++;
        }
        if (lastIndex === 0) {
            if (container.textContent !== text) container.textContent = text;
            return;
        }
        if (lastIndex < text.length) {
            frag.appendChild(document.createTextNode(text.slice(lastIndex)));
        }
        container.textContent = '';
        container.appendChild(frag);
    }

    function getExtension(name) {
        const clean = name.endsWith('/') ? name.slice(0, -1) : name;
        const slashIdx = clean.lastIndexOf('/');
        const base = slashIdx !== -1 ? clean.slice(slashIdx + 1) : clean;
        if (base.startsWith('.') && !base.slice(1).includes('.')) {
            return base.slice(1).toLowerCase();
        }
        const dotIdx = base.lastIndexOf('.');
        return dotIdx > 0 ? base.slice(dotIdx + 1).toLowerCase() : '';
    }

    function isPreviewableExt(ext, isDir) {
        if (isDir) return false;
        return TEXT_EXTS.has(ext) || IMAGE_EXTS.has(ext) || PDF_EXTS.has(ext);
    }

    function getMonacoLanguage(ext) {
        return MONACO_LANG_MAP[ext] || 'plaintext';
    }

    function parseDate(dateStr) {
        if (!dateStr) return 0;
        const match = DATE_REGEX.exec(dateStr);
        if (match) {
            let year = parseInt(match[3], 10);
            if (year < 100) year += 2000;
            return new Date(year, parseInt(match[2], 10) - 1, parseInt(match[1], 10), parseInt(match[4], 10), parseInt(match[5], 10), parseInt(match[6], 10)).getTime();
        }
        const fallback = Date.parse(dateStr);
        return isNaN(fallback) ? 0 : fallback;
    }

    function getRelativeTime(timestamp, nowMs) {
        const diffSec = Math.round((nowMs - timestamp) / 1000);
        if (diffSec < 0) return '';
        if (diffSec < 60) return `${diffSec}s ago`;
        const diffMin = Math.floor(diffSec / 60);
        if (diffMin < 60) return `${diffMin}m ago`;
        const diffHr = Math.floor(diffMin / 60);
        if (diffHr < 24) return `${diffHr}h ago`;
        const diffDays = Math.floor(diffHr / 24);
        if (diffDays === 1) return 'Yesterday';
        if (diffDays < 30) return `${diffDays}d ago`;
        return `${Math.floor(diffDays / 30)}mo ago`;
    }

    const SIZE_MULT = { 'B': 1, 'KB': 1024, 'MB': 1048576, 'GB': 1073741824, 'TB': 1099511627776 };

    function parseSizeToBytes(sizeStr) {
        if (!sizeStr) return 0;
        const clean = sizeStr.replace(',', '.').trim();
        const match = SIZE_REGEX.exec(clean);
        if (!match) return 0;
        const val = parseFloat(match[1]);
        const unit = match[2].toUpperCase();
        return val * (SIZE_MULT[unit] || 1);
    }

    function formatBytes(bytes) {
        if (bytes === 0) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
        const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    function isJunkItem(name) {
        const trimmed = name.endsWith('/') ? name.slice(0, -1) : name;
        const slashIdx = trimmed.lastIndexOf('/');
        const clean = (slashIdx !== -1 ? trimmed.slice(slashIdx + 1) : trimmed).toLowerCase();
        return clean === '.ds_store' ||
               clean === 'thumbs.db' ||
               clean === 'desktop.ini' ||
               clean.startsWith('~$') ||
               SB_JUNK_REGEX.test(clean);
    }

    function getBadgeInfo(ext, isDir) {
        if (isDir) return { label: 'DIR', cls: 'ext-dir' };
        const safeExt = ext || 'file';
        if (safeExt === 'pdf') return { label: 'PDF', cls: 'ext-pdf' };
        if (IMAGE_EXTS.has(safeExt)) return { label: safeExt.slice(0, 4), cls: 'ext-img' };
        if (safeExt === 'xlsx' || safeExt === 'xls' || safeExt === 'xlsm') return { label: safeExt, cls: 'ext-xls' };
        if (safeExt === 'csv' || safeExt === 'tsv') return { label: safeExt, cls: 'ext-csv' };
        if (safeExt === 'md' || safeExt === 'txt' || safeExt === 'rtf') return { label: safeExt, cls: 'ext-md' };
        if (TEXT_EXTS.has(safeExt)) return { label: safeExt.slice(0, 4), cls: 'ext-code' };
        return { label: safeExt.slice(0, 4), cls: 'ext-misc' };
    }

    function urlToLocalPath(fileUrl) {
        const decoded = decodeURIComponent(fileUrl).replace(/^file:\/\/\//i, '');
        if (/^[a-zA-Z]:/.test(decoded)) {
            return decoded.replace(/\//g, '\\');
        }
        return '/' + decoded;
    }

    function readLocalFileText(url) {
        return new Promise((resolve, reject) => {
            if (typeof GM_xmlhttpRequest === 'function') {
                GM_xmlhttpRequest({
                    method: 'GET',
                    url: url,
                    onload: (res) => {
                        if (res.status === 200 || res.status === 0) {
                            resolve(res.responseText);
                        } else {
                            reject(new Error(`Status ${res.status}`));
                        }
                    },
                    onerror: (err) => reject(err)
                });
            } else {
                fetch(url).then(r => r.text()).then(resolve).catch(reject);
            }
        });
    }

    function readLocalFileArrayBuffer(url) {
        return new Promise((resolve, reject) => {
            if (typeof GM_xmlhttpRequest === 'function') {
                GM_xmlhttpRequest({
                    method: 'GET',
                    url: url,
                    responseType: 'arraybuffer',
                    onload: (res) => {
                        if (res.status === 200 || res.status === 0) {
                            resolve(res.response);
                        } else {
                            reject(new Error(`Status ${res.status}`));
                        }
                    },
                    onerror: (err) => reject(err)
                });
            } else {
                reject(new Error('GM_xmlhttpRequest unavailable'));
            }
        });
    }

    /**
     * Parses raw HTML returned by Chromium/Edge/Firefox for a local `file:///` directory.
     */
    function parseDirectoryListingHtml(html, dirUrl, relativePrefix) {
        const results = [];
        ADD_ROW_REGEX.lastIndex = 0;
        let match;
        let matchedAny = false;

        while ((match = ADD_ROW_REGEX.exec(html)) !== null) {
            matchedAny = true;
            try {
                const name = JSON.parse(match[1]);
                const rawUrl = JSON.parse(match[2]);
                if (name === '.' || name === '..') continue;

                const isDir = match[3] === '1' || match[3] === 'true';
                const rawBytes = parseInt(match[4], 10);
                const sizeStr = JSON.parse(match[5]);
                const timeSec = parseInt(match[6], 10);
                const dateStr = JSON.parse(match[7]);

                const resolvedHref = new URL(rawUrl, dirUrl).href + (isDir && !rawUrl.endsWith('/') ? '/' : '');
                const rawName = isDir && !name.endsWith('/') ? name + '/' : name;
                const relPath = relativePrefix + rawName;

                results.push({
                    rawName,
                    relativePath: relPath,
                    href: resolvedHref,
                    isDir,
                    bytes: isDir ? 0 : (rawBytes >= 0 ? rawBytes : parseSizeToBytes(sizeStr)),
                    sizeStr: isDir ? '' : sizeStr,
                    rawDate: dateStr,
                    time: timeSec > 0 ? timeSec * 1000 : parseDate(dateStr)
                });
            } catch (e) {}
        }

        if (!matchedAny) {
            const doc = new DOMParser().parseFromString(html, 'text/html');
            const rows = doc.querySelectorAll('table tr');
            rows.forEach(tr => {
                if (tr.querySelector('th')) return;
                const cells = tr.querySelectorAll('td');
                if (cells.length < 3) return;
                const link = cells[0].querySelector('a');
                if (!link) return;
                const name = link.textContent.trim();
                if (name === '.' || name === '..' || name === 'Parent Directory') return;
                const rawHref = link.getAttribute('href');
                if (!rawHref || rawHref === '../') return;

                const isDir = name.endsWith('/') || rawHref.endsWith('/');
                const resolvedHref = new URL(rawHref, dirUrl).href;
                const rawName = isDir && !name.endsWith('/') ? name + '/' : name;
                const sizeStr = cells[1].textContent.trim();
                const dateStr = cells[cells.length - 1].textContent.trim();

                results.push({
                    rawName,
                    relativePath: relativePrefix + rawName,
                    href: resolvedHref,
                    isDir,
                    bytes: isDir ? 0 : parseSizeToBytes(sizeStr),
                    sizeStr: isDir ? '' : sizeStr,
                    rawDate: dateStr,
                    time: parseDate(dateStr)
                });
            });
        }

        return results;
    }

    // Lazy-Loader for PDF.js
    let pdfjsPromise = null;
    const PDFJS_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174';

    function ensurePdfJsLoaded() {
        if (pageWindow.pdfjsLib) return Promise.resolve(pageWindow.pdfjsLib);
        if (pdfjsPromise) return pdfjsPromise;

        pdfjsPromise = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = `${PDFJS_CDN}/pdf.min.js`;
            script.onload = () => {
                const lib = pageWindow.pdfjsLib;
                if (!lib) {
                    reject(new Error('PDF.js failed to initialize'));
                    return;
                }
                lib.GlobalWorkerOptions.workerSrc = `${PDFJS_CDN}/pdf.worker.min.js`;
                resolve(lib);
            };
            script.onerror = () => reject(new Error('Could not load PDF.js from CDN'));
            document.head.appendChild(script);
        });

        return pdfjsPromise;
    }

    // Lazy-Loader for Monaco Editor
    let monacoEditor = null;
    let monacoLoadingPromise = null;
    const MONACO_BASE = 'https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.45.0/min';

    function ensureMonacoLoaded(container) {
        if (monacoEditor) return Promise.resolve(monacoEditor);
        if (monacoLoadingPromise) return monacoLoadingPromise;

        monacoLoadingPromise = new Promise((resolve, reject) => {
            pageWindow.MonacoEnvironment = {
                getWorkerUrl: function () {
                    const blobCode = `
                        self.MonacoEnvironment = { baseUrl: '${MONACO_BASE}/' };
                        importScripts('${MONACO_BASE}/vs/base/worker/workerMain.js');
                    `;
                    return pageWindow.URL.createObjectURL(new Blob([blobCode], { type: 'text/javascript' }));
                }
            };

            const script = document.createElement('script');
            script.src = `${MONACO_BASE}/vs/loader.min.js`;
            script.onload = () => {
                const req = pageWindow.require;
                if (!req) {
                    reject(new Error('Monaco AMD loader not found'));
                    return;
                }
                req.config({
                    paths: { 'vs': `${MONACO_BASE}/vs` }
                });
                req(['vs/editor/editor.main'], () => {
                    const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
                    monacoEditor = pageWindow.monaco.editor.create(container, {
                        value: '',
                        language: 'plaintext',
                        theme: isDark ? 'vs-dark' : 'vs',
                        readOnly: false,
                        automaticLayout: true,
                        fontFamily: "'JetBrains Mono', Consolas, monospace",
                        fontSize: 12.5,
                        lineNumbersMinChars: 3,
                        minimap: { enabled: false },
                        scrollBeyondLastLine: false,
                        wordWrap: 'on',
                        padding: { top: 10, bottom: 10 }
                    });

                    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => {
                        pageWindow.monaco.editor.setTheme(e.matches ? 'vs-dark' : 'vs');
                    });

                    resolve(monacoEditor);
                });
            };
            script.onerror = () => reject(new Error('Failed to load Monaco CDN'));
            document.head.appendChild(script);
        });

        return monacoLoadingPromise;
    }

    let initialized = false;

    function initDirectoryView() {
        if (initialized || !document.body) return;

        if (document.querySelector('embed[type="application/pdf"]')) {
            style.remove();
            document.documentElement.classList.add('userscript-ready');
            initialized = true;
            return;
        }

        const table = document.querySelector('table');
        if (!table) return;

        if (table.dataset.userscriptInitialized === '1') {
            initialized = true;
            document.documentElement.classList.add('userscript-ready');
            return;
        }

        const allRows = Array.from(table.querySelectorAll('tr')).filter(r => !r.querySelector('th'));
        if (allRows.length === 0 && document.readyState === 'loading') return;

        initialized = true;
        table.dataset.userscriptInitialized = '1';
        table.classList.add('main-dir-table');
        if (formattedTitle) document.title = formattedTitle;

        // 1. Breadcrumb Header
        const headerBar = document.createElement('div');
        headerBar.id = 'custom-header';
        const crumbs = document.createElement('div');
        crumbs.className = 'breadcrumbs';

        const upLink = document.createElement('a');
        upLink.href = '../';
        upLink.textContent = '↑ ..';
        upLink.title = 'Parent Directory (Backspace)';
        upLink.style.fontWeight = '700';
        upLink.style.marginRight = '6px';
        crumbs.appendChild(upLink);

        let cumulativePath = 'file:///';
        pathParts.forEach((part, idx) => {
            cumulativePath += encodeURIComponent(part) + '/';
            if (idx < pathParts.length - 1) {
                const a = document.createElement('a');
                a.href = cumulativePath;
                a.textContent = part;
                crumbs.appendChild(a);
                const sep = document.createElement('span');
                sep.className = 'crumb-sep';
                sep.textContent = '/';
                crumbs.appendChild(sep);
            } else {
                const cur = document.createElement('span');
                cur.className = 'crumb-current';
                cur.textContent = part;
                crumbs.appendChild(cur);
            }
        });

        const copyFolderBtn = document.createElement('button');
        copyFolderBtn.className = 'tool-btn';
        copyFolderBtn.textContent = 'Copy Folder Path';
        copyFolderBtn.addEventListener('click', () => {
            navigator.clipboard.writeText(urlToLocalPath(window.location.href));
            copyFolderBtn.textContent = 'Copied!';
            setTimeout(() => { copyFolderBtn.textContent = 'Copy Folder Path'; }, 1200);
        });

        headerBar.appendChild(crumbs);
        headerBar.appendChild(copyFolderBtn);
        table.parentNode.insertBefore(headerBar, table);

        // 2. Toolbar
        const toolbar = document.createElement('div');
        toolbar.id = 'toolbar';

        const searchInput = document.createElement('input');
        searchInput.type = 'text';
        searchInput.id = 'file-filter';
        searchInput.placeholder = 'Filter (space-separated terms)... Press / to focus';

        let searchSubfolders = false;
        const subSearchBtn = document.createElement('button');
        subSearchBtn.className = 'tool-btn';
        subSearchBtn.textContent = 'Search Subfolders';
        subSearchBtn.title = 'Recursively index and search inside subfolders (Shortcut: s)';

        let hideJunk = true;
        const junkBtn = document.createElement('button');
        junkBtn.className = 'tool-btn active';

        // Image Thumbnail View Mode state & controls
        let viewMode = 'list'; // 'list' | 'thumb'
        let imagesOnlyInThumb = false;
        const THUMB_SIZES = [
            { label: 'S', minW: '140px', imgH: '110px' },
            { label: 'M', minW: '195px', imgH: '150px' },
            { label: 'L', minW: '270px', imgH: '210px' }
        ];
        let thumbSizeIdx = 1;
        let thumbFitCover = true;

        const thumbViewBtn = document.createElement('button');
        thumbViewBtn.className = 'tool-btn';
        thumbViewBtn.textContent = '🖼 Thumb View';
        thumbViewBtn.title = 'Toggle Image Thumbnail Grid View (Shortcut: v)';

        const thumbControls = document.createElement('div');
        thumbControls.id = 'thumb-controls';

        const imagesOnlyBtn = document.createElement('button');
        imagesOnlyBtn.className = 'tool-btn';
        imagesOnlyBtn.textContent = 'Images Only';
        imagesOnlyBtn.title = 'Show only image files in Thumbnail View (Shortcut: i)';

        const thumbSizeBtn = document.createElement('button');
        thumbSizeBtn.className = 'tool-btn';
        thumbSizeBtn.textContent = 'Size: M';
        thumbSizeBtn.title = 'Cycle thumbnail size (Small / Medium / Large)';

        const thumbFitBtn = document.createElement('button');
        thumbFitBtn.className = 'tool-btn';
        thumbFitBtn.textContent = 'Fit: Cover';
        thumbFitBtn.title = 'Toggle thumbnail aspect ratio fit (Cover / Contain)';

        const thumbSortBtn = document.createElement('button');
        thumbSortBtn.className = 'tool-btn';
        thumbSortBtn.textContent = 'Sort: Name ▲';
        thumbSortBtn.title = 'Cycle sort column & direction';

        thumbControls.appendChild(imagesOnlyBtn);
        thumbControls.appendChild(thumbSizeBtn);
        thumbControls.appendChild(thumbFitBtn);
        thumbControls.appendChild(thumbSortBtn);

        const subSearchStatus = document.createElement('span');
        subSearchStatus.id = 'sub-search-status';

        const kbdHint = document.createElement('span');
        kbdHint.className = 'kbd-hint';
        kbdHint.innerHTML = `<kbd>/</kbd> Search &nbsp;<kbd>v</kbd> Thumbs &nbsp;<kbd>s</kbd> Subfolders &nbsp;<kbd>Space</kbd> Preview &nbsp;<kbd>↑↓</kbd> Nav &nbsp;<kbd>c</kbd> Copy Path`;

        toolbar.appendChild(searchInput);
        toolbar.appendChild(thumbViewBtn);
        toolbar.appendChild(thumbControls);
        toolbar.appendChild(subSearchBtn);
        toolbar.appendChild(junkBtn);
        toolbar.appendChild(subSearchStatus);
        toolbar.appendChild(kbdHint);
        table.parentNode.insertBefore(toolbar, table);

        // Thumbnail Grid Container
        const thumbGrid = document.createElement('div');
        thumbGrid.id = 'thumb-grid';
        table.parentNode.insertBefore(thumbGrid, table.nextSibling);

        // Lazy image IntersectionObserver for Thumbnail Grid (observe card container so disconnected/unpainted img children never miss intersection)
        const thumbImgObserver = new IntersectionObserver((entries, obs) => {
            for (let i = 0; i < entries.length; i++) {
                const entry = entries[i];
                if (!entry.isIntersecting) continue;
                const card = entry.target;
                const img = card._thumbImg;
                if (img) {
                    const src = img.dataset.src;
                    if (src) {
                        img.src = src;
                        img.removeAttribute('data-src');
                    }
                    if (img.complete && img.naturalWidth > 0) {
                        img.classList.add('loaded');
                    }
                }
                obs.unobserve(card);
            }
        }, { rootMargin: '450px 0px' });

        // 3. Process Rows & Shared Item Model (with Lazy DOM Materialization for Subfolder Items)
        const tbody = table.querySelector('tbody') || table;
        const rowData = [];
        let junkCount = 0;
        let topLevelImageCount = 0;
        const renderNowMs = Date.now();

        function createDataModel({ row, nameCell, sizeCell, dateCell, link, rawName, relativePath, href, isDir, bytes, sizeStr, rawDate, time, isSubItem }) {
            const ext = getExtension(rawName);
            const isPdf = !isDir && PDF_EXTS.has(ext);
            const isImage = !isDir && IMAGE_EXTS.has(ext);
            const junk = isJunkItem(rawName);
            const canPreview = isPreviewableExt(ext, isDir);
            if (junk && !isSubItem) junkCount++;
            if (isImage && !junk && !isSubItem) topLevelImageCount++;

            let prefixText = '';
            if (isSubItem && relativePath.includes('/')) {
                const cleanRel = relativePath.endsWith('/') ? relativePath.slice(0, -1) : relativePath;
                const lastSlash = cleanRel.lastIndexOf('/');
                if (lastSlash !== -1) {
                    prefixText = cleanRel.slice(0, lastSlash + 1);
                }
            }

            const cleanName = (relativePath.endsWith('/') ? relativePath.slice(0, -1) : relativePath).toLowerCase();
            const searchTarget = `${relativePath} ${rawName} ${rawDate}`.toLowerCase();

            const item = {
                row: row || null,
                nameCell: nameCell || null,
                sizeCell: sizeCell || null,
                dateCell: dateCell || null,
                link: link || null,
                name: rawName,
                ext,
                prefixText,
                prefixSpan: null,
                fileTextSpan: null,
                dateBadge: null,
                thumbCard: null,
                thumbPrefixSpan: null,
                thumbNameSpan: null,
                thumbDateBadge: null,
                relativePath,
                cleanName,
                searchTarget,
                href,
                isDir,
                isPdf,
                isImage,
                junk,
                canPreview,
                bytes,
                sizeStr: sizeStr || (isDir ? '' : formatBytes(bytes)),
                rawDate: rawDate || '',
                time,
                heatClass: '',
                isSubItem: !!isSubItem,
                _rowHlKey: '',
                _thumbHlKey: ''
            };

            if (row) {
                decorateTableRowDom(item);
            }

            return item;
        }

        function decorateTableRowDom(item) {
            const { row, nameCell, dateCell, link, name: rawName, ext, isDir, isPdf, canPreview, prefixText, rawDate, time } = item;
            row._item = item;
            link.classList.add('file-entry-link');

            const badgeInfo = getBadgeInfo(ext, isDir);
            const extBadge = document.createElement('span');
            extBadge.className = `ext-badge ${badgeInfo.cls}`;
            extBadge.textContent = badgeInfo.label;

            link.textContent = '';
            link.appendChild(extBadge);

            const nameWrapper = document.createElement('span');
            if (prefixText) {
                const prefixSpan = document.createElement('span');
                prefixSpan.className = 'subpath-prefix';
                prefixSpan.textContent = prefixText;
                nameWrapper.appendChild(prefixSpan);
                item.prefixSpan = prefixSpan;
            }

            const fileTextSpan = document.createElement('span');
            fileTextSpan.textContent = rawName;
            nameWrapper.appendChild(fileTextSpan);
            link.appendChild(nameWrapper);
            item.fileTextSpan = fileTextSpan;

            if (isPdf) {
                link.target = '_blank';
                link.title = 'Öffnet PDF im nativen Edge-Tab zum Annotieren & direkt Speichern (Strg+S)';
            } else if (canPreview) {
                link.title = 'Click to Preview in Monaco / Quick Look (Ctrl+Click for new tab)';
            }

            const wrap = document.createElement('div');
            wrap.className = 'name-cell-wrap';
            if (link.parentNode) {
                link.parentNode.insertBefore(wrap, link);
            } else {
                nameCell.appendChild(wrap);
            }
            wrap.appendChild(link);

            const actionsWrap = document.createElement('span');
            actionsWrap.className = 'row-actions';

            if (isPdf) {
                const annBtn = document.createElement('button');
                annBtn.type = 'button';
                annBtn.className = 'action-btn annotate-btn';
                annBtn.dataset.action = 'annotate';
                annBtn.textContent = 'Annotate ↗';
                annBtn.title = 'Im nativen Edge PDF-Editor öffnen (Speichert mit Strg+S direkt am Originalplatz)';
                actionsWrap.appendChild(annBtn);
            }

            if (canPreview) {
                const prevBtn = document.createElement('button');
                prevBtn.type = 'button';
                prevBtn.className = 'action-btn';
                prevBtn.dataset.action = 'preview';
                prevBtn.textContent = 'Preview';
                prevBtn.title = 'Split-Screen Quick Look (Space)';
                actionsWrap.appendChild(prevBtn);
            }

            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'action-btn';
            copyBtn.dataset.action = 'copy';
            copyBtn.textContent = 'Copy Path';
            actionsWrap.appendChild(copyBtn);
            wrap.appendChild(actionsWrap);

            if (rawDate) {
                const dateWrap = document.createElement('div');
                dateWrap.className = 'date-cell-wrap';

                const dateBadge = document.createElement('span');
                dateBadge.className = item.heatClass ? `date-badge ${item.heatClass}` : 'date-badge';
                dateBadge.textContent = rawDate;
                dateWrap.appendChild(dateBadge);
                item.dateBadge = dateBadge;

                if (time > 0) {
                    const relText = getRelativeTime(time, renderNowMs);
                    if (relText) {
                        const rel = document.createElement('span');
                        rel.className = 'rel-time';
                        rel.textContent = relText;
                        dateWrap.appendChild(rel);
                    }
                }

                dateCell.textContent = '';
                dateCell.appendChild(dateWrap);
            }
        }

        function ensureRowDom(item) {
            if (item.row) return item.row;
            const tr = document.createElement('tr');
            const nameTd = document.createElement('td');
            const sizeTd = document.createElement('td');
            const dateTd = document.createElement('td');

            const a = document.createElement('a');
            a.href = item.href;
            nameTd.appendChild(a);

            sizeTd.textContent = item.isDir ? '' : item.sizeStr;
            dateTd.textContent = item.rawDate;

            tr.appendChild(nameTd);
            tr.appendChild(sizeTd);
            tr.appendChild(dateTd);

            item.row = tr;
            item.nameCell = nameTd;
            item.sizeCell = sizeTd;
            item.dateCell = dateTd;
            item.link = a;

            decorateTableRowDom(item);
            tbody.appendChild(tr);
            return tr;
        }

        function ensureThumbDom(item) {
            if (item.thumbCard) return item.thumbCard;

            const card = document.createElement('div');
            card.className = 'thumb-card';
            card._item = item;

            const media = document.createElement('div');
            media.className = 'thumb-media';

            if (item.isImage) {
                const img = document.createElement('img');
                img.alt = item.name;
                img.decoding = 'async';
                img.dataset.src = item.href;

                const resPill = document.createElement('span');
                resPill.className = 'thumb-res-pill';
                resPill.style.display = 'none';

                const markImageLoaded = () => {
                    img.classList.add('loaded');
                    if (img.naturalWidth && img.naturalHeight) {
                        resPill.textContent = `${img.naturalWidth}×${img.naturalHeight}`;
                        resPill.style.display = '';
                    }
                };

                img.addEventListener('load', markImageLoaded, { once: true });
                img.addEventListener('error', () => {
                    img.classList.add('loaded');
                }, { once: true });

                card._thumbImg = img;
                media.appendChild(img);
                media.appendChild(resPill);
            } else {
                const ph = document.createElement('div');
                ph.className = 'thumb-placeholder';
                const icon = document.createElement('span');
                icon.className = 'thumb-placeholder-icon';
                icon.textContent = item.isDir ? '📁' : (item.isPdf ? '📕' : (TEXT_EXTS.has(item.ext) ? '📄' : '📦'));
                const badgeInfo = getBadgeInfo(item.ext, item.isDir);
                const badge = document.createElement('span');
                badge.className = `ext-badge ${badgeInfo.cls}`;
                badge.textContent = badgeInfo.label;
                ph.appendChild(icon);
                ph.appendChild(badge);
                media.appendChild(ph);
            }

            // Hover overlay buttons
            const overlay = document.createElement('div');
            overlay.className = 'thumb-overlay-actions';

            if (item.canPreview) {
                const prevBtn = document.createElement('button');
                prevBtn.type = 'button';
                prevBtn.className = 'action-btn';
                prevBtn.dataset.action = 'preview';
                prevBtn.textContent = 'Preview';
                prevBtn.title = 'Quick Look Preview (Space)';
                overlay.appendChild(prevBtn);
            }

            const openBtn = document.createElement('button');
            openBtn.type = 'button';
            openBtn.className = 'action-btn';
            openBtn.dataset.action = 'open-tab';
            openBtn.textContent = '↗';
            openBtn.title = 'Open in new tab';
            overlay.appendChild(openBtn);

            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'action-btn';
            copyBtn.dataset.action = 'copy';
            copyBtn.textContent = 'Copy';
            copyBtn.title = 'Copy local file path (c)';
            overlay.appendChild(copyBtn);

            media.appendChild(overlay);
            card.appendChild(media);

            const meta = document.createElement('div');
            meta.className = 'thumb-meta';

            const titleWrap = document.createElement('div');
            titleWrap.className = 'thumb-title';
            titleWrap.title = item.relativePath;

            if (item.prefixText) {
                const pSpan = document.createElement('span');
                pSpan.className = 'subpath-prefix';
                pSpan.textContent = item.prefixText;
                titleWrap.appendChild(pSpan);
                item.thumbPrefixSpan = pSpan;
            }

            const nSpan = document.createElement('span');
            nSpan.textContent = item.name;
            titleWrap.appendChild(nSpan);
            item.thumbNameSpan = nSpan;

            const subMeta = document.createElement('div');
            subMeta.className = 'thumb-submeta';

            const sizeSpan = document.createElement('span');
            sizeSpan.textContent = item.isDir ? 'Folder' : item.sizeStr;
            subMeta.appendChild(sizeSpan);

            if (item.rawDate) {
                const dBadge = document.createElement('span');
                dBadge.className = item.heatClass ? `date-badge ${item.heatClass}` : 'date-badge';
                dBadge.textContent = item.rawDate.split(',')[0].split(' ')[0];
                dBadge.title = item.rawDate;
                subMeta.appendChild(dBadge);
                item.thumbDateBadge = dBadge;
            }

            meta.appendChild(titleWrap);
            meta.appendChild(subMeta);
            card.appendChild(meta);

            item.thumbCard = card;
            return card;
        }

        // Process initial top-level rows
        for (let i = 0; i < allRows.length; i++) {
            const row = allRows[i];
            const cells = row.querySelectorAll('td');
            if (cells.length < 3) continue;

            const nameCell = cells[0];
            const sizeCell = cells[1];
            const dateCell = cells[cells.length - 1];
            const link = nameCell.querySelector('a');
            if (!link) continue;

            const rawName = link.textContent.trim();
            const href = link.href;
            const isDir = rawName.endsWith('/') || href.endsWith('/');
            const rawDate = dateCell.textContent.trim();
            const time = parseDate(rawDate);
            const sizeStr = sizeCell.textContent.trim();
            const bytes = isDir ? 0 : parseSizeToBytes(sizeStr);

            const itemObj = createDataModel({
                row,
                nameCell,
                sizeCell,
                dateCell,
                link,
                rawName,
                relativePath: rawName,
                href,
                isDir,
                bytes,
                sizeStr,
                rawDate,
                time,
                isSubItem: false
            });

            rowData.push(itemObj);
        }

        // Event Delegation for Table Rows (eliminates thousands of per-row listeners)
        tbody.addEventListener('click', (e) => {
            const tr = e.target.closest('tr');
            if (!tr || !tr._item) return;
            const item = tr._item;

            const actionBtn = e.target.closest('button[data-action]');
            if (actionBtn) {
                e.stopPropagation();
                const action = actionBtn.dataset.action;
                if (action === 'annotate') {
                    window.open(item.href, '_blank');
                } else if (action === 'preview') {
                    selectItemRef(item, false);
                    openPreview(item.href, item.relativePath, true);
                } else if (action === 'copy') {
                    navigator.clipboard.writeText(urlToLocalPath(item.href));
                    actionBtn.textContent = 'Copied!';
                    setTimeout(() => { actionBtn.textContent = 'Copy Path'; }, 1000);
                }
                return;
            }

            const link = e.target.closest('a.file-entry-link');
            if (link && item.canPreview && !item.isPdf) {
                if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                selectItemRef(item, false);
                openPreview(item.href, item.relativePath, false);
            }
        });

        // Event Delegation for Thumbnail Grid Cards
        thumbGrid.addEventListener('click', (e) => {
            const card = e.target.closest('.thumb-card');
            if (!card || !card._item) return;
            const item = card._item;

            const actionBtn = e.target.closest('button[data-action]');
            if (actionBtn) {
                e.stopPropagation();
                const action = actionBtn.dataset.action;
                if (action === 'preview') {
                    selectItemRef(item, false);
                    openPreview(item.href, item.relativePath, true);
                } else if (action === 'open-tab') {
                    window.open(item.href, '_blank');
                } else if (action === 'copy') {
                    navigator.clipboard.writeText(urlToLocalPath(item.href));
                    actionBtn.textContent = '✓';
                    setTimeout(() => { actionBtn.textContent = 'Copy'; }, 1000);
                }
                return;
            }

            if (e.ctrlKey || e.metaKey) {
                window.open(item.href, '_blank');
                return;
            }

            selectItemRef(item, false);
            if (item.isDir) {
                window.location.href = item.href;
            } else if (item.isPdf) {
                window.open(item.href, '_blank');
            } else if (item.canPreview) {
                openPreview(item.href, item.relativePath, false);
            } else {
                window.location.href = item.href;
            }
        });

        // 4. O(N) Rank-Based Date Heatmap using Map & CSS Classes
        function applyDateHeatmap() {
            const timeSet = new Set();
            for (let i = 0; i < rowData.length; i++) {
                const t = rowData[i].time;
                if (t > 0) timeSet.add(t);
            }
            const uniqueTimes = Array.from(timeSet).sort((a, b) => b - a);
            const numUnique = uniqueTimes.length;
            if (numUnique === 0) return;

            const rankMap = new Map();
            for (let i = 0; i < numUnique; i++) {
                rankMap.set(uniqueTimes[i], i);
            }

            for (let i = 0; i < rowData.length; i++) {
                const item = rowData[i];
                if (item.time <= 0) continue;
                const rank = rankMap.get(item.time);
                let nextClass = 'heat-tier-old';

                if (rank === 0) {
                    nextClass = 'heat-tier-1';
                } else if (rank === 1) {
                    nextClass = 'heat-tier-2';
                } else if (rank === 2 || (numUnique > 6 && rank / numUnique <= 0.35)) {
                    nextClass = 'heat-tier-3';
                } else if (rank / numUnique <= 0.7) {
                    nextClass = 'heat-tier-4';
                }

                if (item.heatClass !== nextClass) {
                    item.heatClass = nextClass;
                    if (item.dateBadge) {
                        item.dateBadge.className = `date-badge ${nextClass}`;
                    }
                    if (item.thumbDateBadge) {
                        item.thumbDateBadge.className = `date-badge ${nextClass}`;
                    }
                }
            }
        }

        applyDateHeatmap();

        // 5. Custom High-Speed Sorting Engine (Intl.Collator + DocumentFragment)
        let currentSortCol = 0;
        let currentSortAsc = true;
        const SORT_COL_NAMES = ['Name', 'Size', 'Date'];

        function updateSortIndicators() {
            const allTh = table.querySelectorAll('th');
            allTh.forEach((h, i) => {
                h.classList.remove('sort-asc', 'sort-desc');
                if (i === currentSortCol) {
                    h.classList.add(currentSortAsc ? 'sort-asc' : 'sort-desc');
                }
            });
            const arrow = currentSortAsc ? '▲' : '▼';
            thumbSortBtn.textContent = `Sort: ${SORT_COL_NAMES[currentSortCol] || 'Name'} ${arrow}`;
        }

        function sortRows(colIndex, asc) {
            const hasSearch = searchInput.value.trim().length > 0;
            const dirMul = asc ? 1 : -1;

            rowData.sort((a, b) => {
                if (a.isSubItem !== b.isSubItem && !hasSearch) {
                    return a.isSubItem ? 1 : -1;
                }
                if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
                let cmp = 0;
                if (colIndex === 0) {
                    cmp = NATURAL_COLLATOR.compare(a.cleanName, b.cleanName);
                } else if (colIndex === 1) {
                    cmp = a.bytes - b.bytes;
                } else if (colIndex === 2) {
                    cmp = a.time - b.time;
                }
                return cmp * dirMul;
            });

            const frag = document.createDocumentFragment();
            for (let i = 0; i < rowData.length; i++) {
                if (rowData[i].row) {
                    frag.appendChild(rowData[i].row);
                }
            }
            tbody.appendChild(frag);
        }

        const headers = table.querySelectorAll('th');
        if (headers.length > 0) {
            headers.forEach((th, idx) => {
                const cleanTh = th.cloneNode(true);
                th.parentNode.replaceChild(cleanTh, th);
                if (idx === 0) cleanTh.classList.add('sort-asc');

                cleanTh.addEventListener('click', () => {
                    if (currentSortCol === idx) {
                        currentSortAsc = !currentSortAsc;
                    } else {
                        currentSortCol = idx;
                        currentSortAsc = (idx === 0);
                    }
                    updateSortIndicators();
                    sortRows(currentSortCol, currentSortAsc);
                    updateView();
                });
            });
        }

        thumbSortBtn.addEventListener('click', () => {
            if (currentSortAsc) {
                currentSortAsc = false;
            } else {
                currentSortCol = (currentSortCol + 1) % 3;
                currentSortAsc = (currentSortCol === 0);
            }
            updateSortIndicators();
            sortRows(currentSortCol, currentSortAsc);
            updateView();
        });

        sortRows(0, true);

        // 6. Recursive Subfolder Crawler (with Lazy DOM & Throttled Batch Refreshes)
        let crawlStarted = false;
        let crawlFinished = false;
        let crawledSubItemCount = 0;
        let crawlUiTimer = null;
        const MAX_CRAWL_DEPTH = 5;
        const MAX_CRAWL_DIRS = 250;
        const MAX_SUB_ITEMS = 6000;

        function scheduleCrawlUiUpdate() {
            if (crawlUiTimer) return;
            crawlUiTimer = setTimeout(() => {
                crawlUiTimer = null;
                applyDateHeatmap();
                sortRows(currentSortCol, currentSortAsc);
                updateView();
            }, 140);
        }

        async function startSubfolderCrawl() {
            if (crawlStarted) return;
            crawlStarted = true;

            const queue = rowData
                .filter(d => d.isDir && !d.isSubItem && !d.junk)
                .filter(d => !IGNORED_SUBDIRS.has(d.name.replace(/\/$/, '').toLowerCase()))
                .map(d => ({
                    url: d.href,
                    prefix: d.name.endsWith('/') ? d.name : d.name + '/',
                    depth: 1
                }));

            const visited = new Set([window.location.href]);
            let scannedDirs = 0;
            const CONCURRENCY = 5;

            subSearchStatus.textContent = queue.length > 0 ? `Indexing subfolders (0/${queue.length})...` : 'No subfolders found';

            async function worker() {
                while (queue.length > 0 && scannedDirs < MAX_CRAWL_DIRS && crawledSubItemCount < MAX_SUB_ITEMS) {
                    const current = queue.shift();
                    if (!current || visited.has(current.url)) continue;
                    visited.add(current.url);
                    scannedDirs++;

                    try {
                        const html = await readLocalFileText(current.url);
                        const entries = parseDirectoryListingHtml(html, current.url, current.prefix);
                        let addedBatch = false;

                        for (let i = 0; i < entries.length; i++) {
                            if (crawledSubItemCount >= MAX_SUB_ITEMS) break;
                            const entry = entries[i];

                            const cleanFolderName = entry.rawName.replace(/\/$/, '').toLowerCase();
                            if (entry.isDir && current.depth < MAX_CRAWL_DEPTH && !IGNORED_SUBDIRS.has(cleanFolderName) && !isJunkItem(entry.rawName)) {
                                queue.push({
                                    url: entry.href,
                                    prefix: entry.relativePath,
                                    depth: current.depth + 1
                                });
                            }

                            // Lazy DOM: only create lightweight data model during crawl; DOM is materialized on demand
                            const itemObj = createDataModel({
                                row: null,
                                nameCell: null,
                                sizeCell: null,
                                dateCell: null,
                                link: null,
                                rawName: entry.rawName,
                                relativePath: entry.relativePath,
                                href: entry.href,
                                isDir: entry.isDir,
                                bytes: entry.bytes,
                                sizeStr: entry.sizeStr,
                                rawDate: entry.rawDate,
                                time: entry.time,
                                isSubItem: true
                            });

                            rowData.push(itemObj);
                            crawledSubItemCount++;
                            addedBatch = true;
                        }

                        subSearchStatus.textContent = `Indexing (${scannedDirs} dirs, ${crawledSubItemCount} items)...`;

                        if (addedBatch) {
                            scheduleCrawlUiUpdate();
                        }
                    } catch (err) {
                        // Ignore inaccessible directories
                    }
                }
            }

            const workers = Array.from({ length: CONCURRENCY }, () => worker());
            await Promise.all(workers);

            if (crawlUiTimer) {
                clearTimeout(crawlUiTimer);
                crawlUiTimer = null;
            }
            crawlFinished = true;
            applyDateHeatmap();
            sortRows(currentSortCol, currentSortAsc);
            updateView();
            subSearchStatus.textContent = `Indexed ${crawledSubItemCount} subfolder items`;
        }

        function toggleSubfolderSearch(forceState) {
            searchSubfolders = typeof forceState === 'boolean' ? forceState : !searchSubfolders;
            subSearchBtn.classList.toggle('active', searchSubfolders);

            if (searchSubfolders && !crawlStarted) {
                startSubfolderCrawl();
            } else if (!searchSubfolders) {
                subSearchStatus.textContent = '';
            } else if (crawlFinished) {
                subSearchStatus.textContent = `Indexed ${crawledSubItemCount} subfolder items`;
            }
            updateView();
        }

        subSearchBtn.addEventListener('click', () => toggleSubfolderSearch());

        // 7. Image Thumbnail View Mode Controls
        function applyThumbSizing() {
            const preset = THUMB_SIZES[thumbSizeIdx];
            document.documentElement.style.setProperty('--thumb-min-w', preset.minW);
            document.documentElement.style.setProperty('--thumb-img-h', preset.imgH);
            document.documentElement.style.setProperty('--thumb-fit', thumbFitCover ? 'cover' : 'contain');
            thumbSizeBtn.textContent = `Size: ${preset.label}`;
            thumbFitBtn.textContent = thumbFitCover ? 'Fit: Cover' : 'Fit: Contain';
            thumbFitBtn.classList.toggle('active', !thumbFitCover);
        }

        function toggleThumbView(forceMode) {
            if (typeof forceMode === 'string') {
                viewMode = forceMode;
            } else {
                viewMode = viewMode === 'list' ? 'thumb' : 'list';
            }
            const isThumb = viewMode === 'thumb';
            thumbViewBtn.classList.toggle('active', isThumb);
            thumbControls.classList.toggle('visible', isThumb);
            table.classList.toggle('hidden-view', isThumb);
            thumbGrid.classList.toggle('active', isThumb);
            document.documentElement.classList.add('userscript-ready');
            updateView();
        }

        thumbViewBtn.addEventListener('click', () => toggleThumbView());

        imagesOnlyBtn.addEventListener('click', () => {
            imagesOnlyInThumb = !imagesOnlyInThumb;
            imagesOnlyBtn.classList.toggle('active', imagesOnlyInThumb);
            updateView();
        });

        thumbSizeBtn.addEventListener('click', () => {
            thumbSizeIdx = (thumbSizeIdx + 1) % THUMB_SIZES.length;
            applyThumbSizing();
        });

        thumbFitBtn.addEventListener('click', () => {
            thumbFitCover = !thumbFitCover;
            applyThumbSizing();
        });

        applyThumbSizing();
        document.documentElement.classList.add('userscript-ready');

        // 8. Sticky Footer, Multi-Term Filter & Diffed Live Highlighting Engine
        const footer = document.createElement('div');
        footer.id = 'status-footer';
        document.body.appendChild(footer);

        let selectedIndex = -1;
        let activeSelectedItem = null;
        let visibleItems = [];

        function updateView() {
            const rawQuery = searchInput.value.toLowerCase().trim();
            const terms = rawQuery ? rawQuery.split(/\s+/).filter(Boolean) : [];
            const currentHlKey = terms.join('\0');
            const highlightRegex = buildHighlightRegex(terms);
            const isThumb = viewMode === 'thumb';

            visibleItems = [];
            let dirCount = 0;
            let fileCount = 0;
            let imageCount = 0;
            let subMatchCount = 0;
            let totalBytes = 0;

            const thumbFrag = isThumb ? document.createDocumentFragment() : null;
            let anyNewlyCreatedRows = false;

            for (let i = 0; i < rowData.length; i++) {
                const item = rowData[i];

                if (item.isSubItem && !searchSubfolders) {
                    if (item.row && item.row.style.display !== 'none') {
                        item.row.style.display = 'none';
                    }
                    continue;
                }

                const hiddenByJunk = hideJunk && item.junk;
                const hiddenByImagesOnly = isThumb && imagesOnlyInThumb && !item.isImage;
                let matchesSearch = true;
                if (terms.length > 0) {
                    for (let t = 0; t < terms.length; t++) {
                        if (!item.searchTarget.includes(terms[t])) {
                            matchesSearch = false;
                            break;
                        }
                    }
                }

                if (matchesSearch && !hiddenByJunk && !hiddenByImagesOnly) {
                    visibleItems.push(item);
                    if (item.isSubItem) subMatchCount++;
                    if (item.isDir) {
                        dirCount++;
                    } else {
                        fileCount++;
                        totalBytes += item.bytes;
                        if (item.isImage) imageCount++;
                    }

                    if (isThumb) {
                        const card = ensureThumbDom(item);
                        if (item._thumbHlKey !== currentHlKey) {
                            if (item.thumbPrefixSpan) {
                                renderHighlightedText(item.thumbPrefixSpan, item.prefixText, highlightRegex);
                            }
                            renderHighlightedText(item.thumbNameSpan, item.name, highlightRegex);
                            item._thumbHlKey = currentHlKey;
                        }
                        thumbFrag.appendChild(card);
                    } else {
                        if (!item.row) {
                            ensureRowDom(item);
                            anyNewlyCreatedRows = true;
                        }
                        if (item.row.style.display !== '') {
                            item.row.style.display = '';
                        }
                        if (item._rowHlKey !== currentHlKey) {
                            if (item.prefixSpan) {
                                renderHighlightedText(item.prefixSpan, item.prefixText, highlightRegex);
                            }
                            renderHighlightedText(item.fileTextSpan, item.name, highlightRegex);
                            if (item.dateBadge) {
                                renderHighlightedText(item.dateBadge, item.rawDate, highlightRegex);
                            }
                            item._rowHlKey = currentHlKey;
                        }
                    }
                } else {
                    if (!isThumb && item.row && item.row.style.display !== 'none') {
                        item.row.style.display = 'none';
                    }
                }
            }

            if (anyNewlyCreatedRows && !isThumb) {
                // Keep newly materialized subfolder rows in sorted DOM order
                const rowFrag = document.createDocumentFragment();
                for (let i = 0; i < rowData.length; i++) {
                    if (rowData[i].row) rowFrag.appendChild(rowData[i].row);
                }
                tbody.appendChild(rowFrag);
            }

            if (isThumb) {
                thumbGrid.textContent = '';
                if (visibleItems.length === 0) {
                    const emptyMsg = document.createElement('div');
                    emptyMsg.className = 'thumb-empty';
                    emptyMsg.textContent = imagesOnlyInThumb
                        ? 'No matching images in this view. Click "Images Only" (or press i) to show folders and other files.'
                        : 'No matching items found.';
                    thumbGrid.appendChild(emptyMsg);
                } else {
                    thumbGrid.appendChild(thumbFrag);
                    for (let i = 0; i < visibleItems.length; i++) {
                        const card = visibleItems[i].thumbCard;
                        if (card && card._thumbImg) {
                            if (card._thumbImg.dataset.src) {
                                thumbImgObserver.observe(card);
                            } else if (card._thumbImg.complete && card._thumbImg.naturalWidth > 0) {
                                card._thumbImg.classList.add('loaded');
                            }
                        }
                    }
                }
            }

            const totalKnownImages = searchSubfolders ? imageCount : topLevelImageCount;
            thumbViewBtn.textContent = totalKnownImages > 0 ? `🖼 Thumb View (${totalKnownImages})` : '🖼 Thumb View';
            junkBtn.textContent = hideJunk ? `Junk Hidden (${junkCount})` : `Showing Junk (${junkCount})`;
            junkBtn.classList.toggle('active', hideJunk);

            const subInfo = searchSubfolders ? ` • <strong>${subMatchCount}</strong> from subfolders` : '';
            const imgInfo = imageCount > 0 ? ` • <strong>${imageCount}</strong> images` : '';
            footer.innerHTML = `
                <span><strong>${dirCount}</strong> folders, <strong>${fileCount}</strong> files (${formatBytes(totalBytes)})${imgInfo}${subInfo}</span>
                <span>${hideJunk && junkCount > 0 ? `${junkCount} temp/system items hidden (press 'h' to show)` : 'All items visible'}</span>
            `;

            if (selectedIndex >= visibleItems.length) {
                selectedIndex = visibleItems.length - 1;
            }
            highlightSelection(false);
        }

        function highlightSelection(scrollIntoView = true) {
            if (activeSelectedItem) {
                if (activeSelectedItem.row) activeSelectedItem.row.classList.remove('kb-selected');
                if (activeSelectedItem.thumbCard) activeSelectedItem.thumbCard.classList.remove('kb-selected');
                activeSelectedItem = null;
            }
            if (selectedIndex >= 0 && selectedIndex < visibleItems.length) {
                const item = visibleItems[selectedIndex];
                activeSelectedItem = item;
                const targetEl = viewMode === 'thumb' ? item.thumbCard : item.row;
                if (targetEl) {
                    targetEl.classList.add('kb-selected');
                    if (scrollIntoView) {
                        targetEl.scrollIntoView({ block: 'nearest' });
                    }
                }
            }
        }

        function selectItemRef(item, scrollIntoView = false) {
            const idx = visibleItems.indexOf(item);
            if (idx !== -1) {
                selectedIndex = idx;
                highlightSelection(scrollIntoView);
            }
        }

        let filterRafId = 0;
        searchInput.addEventListener('input', () => {
            if (filterRafId) cancelAnimationFrame(filterRafId);
            filterRafId = requestAnimationFrame(() => {
                filterRafId = 0;
                selectedIndex = 0;
                updateView();
            });
        });

        junkBtn.addEventListener('click', () => {
            hideJunk = !hideJunk;
            updateView();
        });

        // 9. Quick Look Drawer
        const drawer = document.createElement('div');
        drawer.id = 'preview-drawer';
        drawer.innerHTML = `
            <div id="preview-header">
                <span id="preview-title">Quick Look</span>
                <div id="preview-controls">
                    <button class="tool-btn" id="csv-mode-btn" style="display:none;">Table View</button>
                    <button class="tool-btn" id="monaco-save-btn" style="display:none;" title="Änderungen speichern">Save File 💾</button>
                    <a class="tool-btn" id="preview-open-raw" target="_blank" title="Öffnet Originaldatei im neuen Tab">Open in Tab ↗</a>
                    <button class="tool-btn" id="preview-close">Close (Esc)</button>
                </div>
            </div>
            <div id="pdf-annotate-banner">
                <span>💡 <strong>Schnell-Vorschau (PDF.js):</strong> Zum Annotieren & Speichern (<code>Strg+S</code>) im Tab öffnen:</span>
                <a class="tool-btn active" id="banner-annotate-link" target="_blank">Im Edge PDF-Editor öffnen ↗</a>
            </div>
            <div id="preview-body">
                <div id="monaco-container"></div>
                <div id="custom-preview-container"></div>
            </div>
        `;
        document.body.appendChild(drawer);

        const monacoContainer = document.getElementById('monaco-container');
        const customContainer = document.getElementById('custom-preview-container');
        const previewTitle = document.getElementById('preview-title');
        const openRawLink = document.getElementById('preview-open-raw');
        const bannerAnnotateLink = document.getElementById('banner-annotate-link');
        const pdfBanner = document.getElementById('pdf-annotate-banner');
        const csvModeBtn = document.getElementById('csv-mode-btn');
        const monacoSaveBtn = document.getElementById('monaco-save-btn');

        let currentPreviewUrl = '';
        let currentPreviewName = '';
        let currentCsvText = '';
        let currentCsvExt = '';
        let csvTableMode = false;
        let previewRenderToken = 0;
        let activePdfTask = null;

        function closeDrawer() {
            previewRenderToken++;
            if (activePdfTask) {
                try { activePdfTask.destroy(); } catch (e) {}
                activePdfTask = null;
            }
            drawer.classList.remove('open');
            document.body.classList.remove('drawer-open');
            currentPreviewUrl = '';
        }

        document.getElementById('preview-close').addEventListener('click', closeDrawer);

        monacoSaveBtn.addEventListener('click', async () => {
            if (!monacoEditor) return;
            try {
                if (pageWindow.showSaveFilePicker) {
                    const cleanSuggested = currentPreviewName.split('/').pop();
                    const handle = await pageWindow.showSaveFilePicker({
                        suggestedName: cleanSuggested
                    });
                    const writable = await handle.createWritable();
                    await writable.write(monacoEditor.getValue());
                    await writable.close();
                    monacoSaveBtn.textContent = 'Saved! ✓';
                    setTimeout(() => { monacoSaveBtn.textContent = 'Save File 💾'; }, 1500);
                }
            } catch (e) {}
        });

        function renderCsvTable(text, ext) {
            const sep = ext === 'tsv' ? '\t' : (text.split('\n')[0].includes(';') ? ';' : ',');
            const lines = text.trim().split(/\r?\n/).slice(0, 250);
            const tbl = document.createElement('table');
            tbl.className = 'csv-preview-table';
            const frag = document.createDocumentFragment();
            lines.forEach((line, idx) => {
                const tr = document.createElement('tr');
                line.split(sep).forEach(col => {
                    const cell = document.createElement(idx === 0 ? 'th' : 'td');
                    cell.textContent = col.replace(/^"|"$/g, '');
                    tr.appendChild(cell);
                });
                frag.appendChild(tr);
            });
            tbl.appendChild(frag);
            customContainer.textContent = '';
            customContainer.appendChild(tbl);
        }

        csvModeBtn.addEventListener('click', () => {
            csvTableMode = !csvTableMode;
            if (csvTableMode) {
                csvModeBtn.textContent = 'Monaco Code View';
                monacoContainer.style.display = 'none';
                customContainer.style.display = 'block';
                renderCsvTable(currentCsvText, currentCsvExt);
            } else {
                csvModeBtn.textContent = 'Table View';
                customContainer.style.display = 'none';
                monacoContainer.style.display = 'block';
                if (monacoEditor) monacoEditor.layout();
            }
        });

        async function openPreview(url, name, toggleIfSame = true) {
            if (toggleIfSame && drawer.classList.contains('open') && currentPreviewUrl === url) {
                closeDrawer();
                return;
            }

            const token = ++previewRenderToken;
            if (activePdfTask) {
                try { activePdfTask.destroy(); } catch (e) {}
                activePdfTask = null;
            }

            currentPreviewUrl = url;
            currentPreviewName = name;
            previewTitle.textContent = name;
            openRawLink.href = url;
            bannerAnnotateLink.href = url;
            drawer.classList.add('open');
            document.body.classList.add('drawer-open');

            const ext = getExtension(name);
            const isCsv = (ext === 'csv' || ext === 'tsv');
            const isPdf = PDF_EXTS.has(ext);

            csvModeBtn.style.display = isCsv ? 'inline-flex' : 'none';
            monacoSaveBtn.style.display = TEXT_EXTS.has(ext) ? 'inline-flex' : 'none';
            pdfBanner.style.display = isPdf ? 'flex' : 'none';
            csvTableMode = false;
            csvModeBtn.textContent = 'Table View';

            // Case 1: PDF Split-Screen Preview via PDF.js Canvas
            if (isPdf) {
                monacoContainer.style.display = 'none';
                customContainer.style.display = 'block';
                customContainer.innerHTML = '<div style="padding:16px;color:var(--muted-color);">Loading PDF in Quick Look...</div>';
                try {
                    const [buffer, pdfjsLib] = await Promise.all([
                        readLocalFileArrayBuffer(url),
                        ensurePdfJsLoaded()
                    ]);
                    if (token !== previewRenderToken) return;

                    const uint8Array = new Uint8Array(buffer);
                    const loadingTask = pdfjsLib.getDocument({ data: uint8Array });
                    activePdfTask = loadingTask;
                    const pdf = await loadingTask.promise;
                    if (token !== previewRenderToken) return;

                    const listWrap = document.createElement('div');
                    listWrap.className = 'pdf-canvas-list';
                    customContainer.textContent = '';
                    customContainer.appendChild(listWrap);

                    const maxPages = Math.min(pdf.numPages, 25);
                    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
                        if (token !== previewRenderToken) return;
                        const page = await pdf.getPage(pageNum);
                        if (token !== previewRenderToken) return;
                        const viewport = page.getViewport({ scale: 1.35 });
                        const canvas = document.createElement('canvas');
                        const ctx = canvas.getContext('2d');
                        canvas.width = viewport.width;
                        canvas.height = viewport.height;
                        listWrap.appendChild(canvas);
                        await page.render({ canvasContext: ctx, viewport: viewport }).promise;
                    }
                } catch (err) {
                    if (token !== previewRenderToken) return;
                    customContainer.innerHTML = `
                        <div style="padding:16px;">
                            <p style="color:var(--heat-1-fg);font-weight:600;">Could not render PDF preview (${err.message || err}).</p>
                            <p style="margin-top:8px;"><a href="${url}" target="_blank" class="tool-btn active">Im Edge PDF-Editor öffnen ↗</a></p>
                        </div>
                    `;
                }
                return;
            }

            // Case 2: Images (with click-to-zoom and resolution indicator)
            if (IMAGE_EXTS.has(ext)) {
                monacoContainer.style.display = 'none';
                customContainer.style.display = 'block';
                customContainer.textContent = '';

                const wrap = document.createElement('div');
                wrap.className = 'img-wrap';

                const img = document.createElement('img');
                img.src = url;
                img.alt = name;
                img.title = 'Click image to toggle 100% zoom';

                const metaBar = document.createElement('div');
                metaBar.className = 'img-meta-bar';
                metaBar.textContent = 'Loading image...';

                img.addEventListener('load', () => {
                    if (token !== previewRenderToken) return;
                    metaBar.textContent = `${img.naturalWidth} × ${img.naturalHeight} px • Click image to zoom`;
                }, { once: true });

                img.addEventListener('click', () => {
                    wrap.classList.toggle('zoomed');
                });

                wrap.appendChild(img);
                wrap.appendChild(metaBar);
                customContainer.appendChild(wrap);
                return;
            }

            // Case 3: Text / Code / Markdown / CSV -> Monaco Editor
            if (TEXT_EXTS.has(ext)) {
                customContainer.style.display = 'block';
                monacoContainer.style.display = 'none';
                customContainer.innerHTML = '<div style="padding:16px;color:var(--muted-color);">Loading in Monaco Editor...</div>';

                try {
                    const [text, editor] = await Promise.all([
                        readLocalFileText(url),
                        ensureMonacoLoaded(monacoContainer)
                    ]);

                    if (token !== previewRenderToken) return;

                    if (isCsv) {
                        currentCsvText = text;
                        currentCsvExt = ext;
                    }

                    customContainer.style.display = 'none';
                    monacoContainer.style.display = 'block';

                    const lang = getMonacoLanguage(ext);
                    const model = editor.getModel();
                    pageWindow.monaco.editor.setModelLanguage(model, lang);
                    editor.setValue(text.slice(0, 500000));
                    editor.setScrollTop(0);
                    editor.layout();
                } catch (err) {
                    if (token !== previewRenderToken) return;
                    customContainer.style.display = 'block';
                    monacoContainer.style.display = 'none';
                    customContainer.innerHTML = `
                        <div style="padding:16px;">
                            <p style="color:var(--heat-1-fg);font-weight:600;">Could not load file into Monaco (${err.message || err}).</p>
                        </div>
                    `;
                }
                return;
            }

            monacoContainer.style.display = 'none';
            customContainer.style.display = 'block';
            customContainer.innerHTML = `<div style="padding:16px;color:var(--muted-color);">No inline preview for <strong>.${ext}</strong> files.</div>`;
        }

        // Helper to compute column count in Thumb Grid for 2D ArrowUp/ArrowDown navigation
        function getThumbGridColumnCount() {
            if (viewMode !== 'thumb' || visibleItems.length < 2) return 1;
            const firstCard = visibleItems[0].thumbCard;
            if (!firstCard) return 1;
            const firstTop = firstCard.offsetTop;
            for (let i = 1; i < visibleItems.length; i++) {
                const c = visibleItems[i].thumbCard;
                if (c && c.offsetTop > firstTop) {
                    return i;
                }
            }
            return visibleItems.length;
        }

        let navPreviewTimer = null;
        function scheduleNavPreview() {
            if (!drawer.classList.contains('open')) return;
            if (navPreviewTimer) clearTimeout(navPreviewTimer);
            navPreviewTimer = setTimeout(() => {
                navPreviewTimer = null;
                const item = visibleItems[selectedIndex];
                if (item && item.canPreview) {
                    openPreview(item.href, item.relativePath, false);
                }
            }, 55);
        }

        // 10. Global Keyboard Navigation (1D List + 2D Thumbnail Grid)
        document.addEventListener('keydown', (e) => {
            const inInput = document.activeElement === searchInput;
            const inMonaco = monacoContainer.contains(document.activeElement);

            if (e.key === 'Escape') {
                if (drawer.classList.contains('open')) {
                    closeDrawer();
                } else if (inInput || searchInput.value) {
                    searchInput.value = '';
                    searchInput.blur();
                    updateView();
                }
                return;
            }

            if (inMonaco) return;

            if (e.key === '/' && !inInput) {
                e.preventDefault();
                searchInput.focus();
                searchInput.select();
                return;
            }

            const isThumb = viewMode === 'thumb';

            if (isThumb && !inInput && e.key === 'ArrowRight') {
                e.preventDefault();
                if (visibleItems.length === 0) return;
                selectedIndex = selectedIndex < visibleItems.length - 1 ? selectedIndex + 1 : 0;
                highlightSelection(true);
                scheduleNavPreview();
            } else if (isThumb && !inInput && e.key === 'ArrowLeft') {
                e.preventDefault();
                if (visibleItems.length === 0) return;
                selectedIndex = selectedIndex > 0 ? selectedIndex - 1 : visibleItems.length - 1;
                highlightSelection(true);
                scheduleNavPreview();
            } else if (e.key === 'ArrowDown' || (!inInput && e.key === 'j')) {
                e.preventDefault();
                if (inInput) searchInput.blur();
                if (visibleItems.length === 0) return;
                const step = (isThumb && e.key === 'ArrowDown') ? getThumbGridColumnCount() : 1;
                if (selectedIndex < 0) {
                    selectedIndex = 0;
                } else if (selectedIndex + step < visibleItems.length) {
                    selectedIndex += step;
                } else if (step === 1) {
                    selectedIndex = 0;
                } else {
                    selectedIndex = visibleItems.length - 1;
                }
                highlightSelection(true);
                scheduleNavPreview();
            } else if (e.key === 'ArrowUp' || (!inInput && e.key === 'k')) {
                e.preventDefault();
                if (inInput) searchInput.blur();
                if (visibleItems.length === 0) return;
                const step = (isThumb && e.key === 'ArrowUp') ? getThumbGridColumnCount() : 1;
                if (selectedIndex < 0) {
                    selectedIndex = visibleItems.length - 1;
                } else if (selectedIndex - step >= 0) {
                    selectedIndex -= step;
                } else if (step === 1) {
                    selectedIndex = visibleItems.length - 1;
                } else {
                    selectedIndex = 0;
                }
                highlightSelection(true);
                scheduleNavPreview();
            } else if (e.key === 'Enter' && selectedIndex >= 0 && visibleItems[selectedIndex]) {
                e.preventDefault();
                const item = visibleItems[selectedIndex];
                if (item.isPdf) {
                    window.open(item.href, '_blank');
                } else if (item.canPreview && !e.ctrlKey && !e.shiftKey) {
                    openPreview(item.href, item.relativePath, true);
                } else {
                    window.location.href = item.href;
                }
            } else if (!inInput && (e.key === ' ' || e.key === 'p') && selectedIndex >= 0 && visibleItems[selectedIndex]) {
                e.preventDefault();
                const item = visibleItems[selectedIndex];
                if (item.canPreview) openPreview(item.href, item.relativePath, true);
            } else if (!inInput && e.key === 'c' && selectedIndex >= 0 && visibleItems[selectedIndex]) {
                e.preventDefault();
                const item = visibleItems[selectedIndex];
                navigator.clipboard.writeText(urlToLocalPath(item.href));
                const containerEl = isThumb ? item.thumbCard : item.row;
                const btn = containerEl ? containerEl.querySelector('button[data-action="copy"]') : null;
                if (btn) {
                    const prevText = btn.textContent;
                    btn.textContent = 'Copied!';
                    setTimeout(() => { btn.textContent = prevText; }, 1000);
                }
            } else if (!inInput && e.key === 'Backspace') {
                e.preventDefault();
                window.location.href = '../';
            } else if (!inInput && e.key === 'h') {
                e.preventDefault();
                hideJunk = !hideJunk;
                updateView();
            } else if (!inInput && e.key === 's') {
                e.preventDefault();
                toggleSubfolderSearch();
            } else if (!inInput && e.key === 'v') {
                e.preventDefault();
                toggleThumbView();
            } else if (!inInput && e.key === 'i' && viewMode === 'thumb') {
                e.preventDefault();
                imagesOnlyInThumb = !imagesOnlyInThumb;
                imagesOnlyBtn.classList.toggle('active', imagesOnlyInThumb);
                updateView();
            }
        });

        updateView();
        document.documentElement.classList.add('userscript-ready');
    }

    const observer = new MutationObserver(() => {
        const tbody = document.querySelector('tbody');
        if (tbody && tbody.children.length > 0) {
            observer.disconnect();
            initDirectoryView();
        }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });

    window.addEventListener('DOMContentLoaded', () => {
        setTimeout(() => {
            observer.disconnect();
            initDirectoryView();
            document.documentElement.classList.add('userscript-ready');
        }, 30);
    });
})();
