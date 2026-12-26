// ==UserScript==
// @name         MouseHunt - Snowball Showdown Helper
// @namespace    http://tampermonkey.net/
// @version      1.0.3
// @description  Shows the hit chance on every Snowball Showdown square and marks the best one to throw at next.
// @author       tanwj14
// @match        https://www.mousehuntgame.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=mousehuntgame.com
// @grant        none
// @run-at       document-start
// @updateURL    https://raw.githubusercontent.com/tanwj14/game-userscripts/main/games/mousehunt/mousehunt-snowball-showdown-helper.user.js
// @downloadURL  https://raw.githubusercontent.com/tanwj14/game-userscripts/main/games/mousehunt/mousehunt-snowball-showdown-helper.user.js
// ==/UserScript==

(function () {
    'use strict';

    const ENDPOINT = /\/managers\/ajax\/events\/snowball_showdown\.php/;
    const EXACT_LIMIT = 3e6;   // count every layout below this, sample above it
    const SAMPLES = 30000;
    const MAX_TRIES = 2e6;

    // ---- Solver (no DOM) ----

    // Cell sets are three 30-bit masks, enough for 90 squares (the board has 66).
    function placementsFor(shape, board) {
        const out = [];
        for (const map of Object.values(shape.maps)) {
            const cells = [];
            map.forEach((row, y) => row.forEach((on, x) => { if (on) cells.push([y, x]); }));
            const h = Math.max(...cells.map((c) => c[0])) + 1;
            const w = Math.max(...cells.map((c) => c[1])) + 1;
            for (let y0 = 0; y0 + h <= board.height; y0++) {
                for (let x0 = 0; x0 + w <= board.width; x0++) {
                    const at = cells.map(([y, x]) => (y0 + y) * board.width + x0 + x);
                    if (at.some((i) => board.cells[i] === 'blocked')) continue;
                    // Fully hit but not reported complete: can't be this shape.
                    if (at.every((i) => board.cells[i] === 'hit')) continue;
                    const m = [0, 0, 0];
                    for (const i of at) m[(i / 30) | 0] |= 1 << (i % 30);
                    out.push({ at, a: m[0], b: m[1], c: m[2], n: 0 });
                }
            }
        }
        return out;
    }

    function rng(seed) {
        return () => {
            seed = (seed + 0x6D2B79F5) | 0;
            let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // board: { width, height, cells: ('open'|'hit'|'blocked')[], shapes: [{ maps }] }
    // Returns { chance[], best, exact }, or null when no layout fits.
    function solve(board) {
        const lists = board.shapes.map((s) => placementsFor(s, board));
        if (!lists.length || lists.some((l) => !l.length)) return null;
        const hits = board.cells.flatMap((c, i) => (c === 'hit' ? [i] : []));
        const covering = hits.map((i) => lists.map((l) => l.filter((p) => p.at.includes(i))));
        const chosen = new Array(lists.length).fill(null);

        // Give every hit an owner shape, then hand over to visit(). Each layout is reached once.
        function coverHits(a, b, c, visit) {
            const h = hits.findIndex((i) => !([a, b, c][(i / 30) | 0] & (1 << (i % 30))));
            if (h < 0) return visit(a, b, c);
            for (let s = 0; s < lists.length; s++) {
                if (chosen[s]) continue;
                for (const p of covering[h][s]) {
                    if ((p.a & a) | (p.b & b) | (p.c & c)) continue;
                    chosen[s] = p;
                    coverHits(a | p.a, b | p.b, c | p.c, visit);
                }
                chosen[s] = null;
            }
        }
        const freeCombos = () => lists.reduce((n, l, s) => (chosen[s] ? n : n * l.length), 1);

        let combos = 0;
        coverHits(0, 0, 0, () => { combos += freeCombos(); });
        const exact = combos <= EXACT_LIMIT;
        let total = 0;

        if (exact) {
            const fillFree = (s, a, b, c) => {
                if (s === lists.length) return 1;
                if (chosen[s]) return fillFree(s + 1, a, b, c);
                let sum = 0;
                for (const p of lists[s]) {
                    if ((p.a & a) | (p.b & b) | (p.c & c)) continue;
                    const n = fillFree(s + 1, a | p.a, b | p.b, c | p.c);
                    p.n += n;
                    sum += n;
                }
                return sum;
            };
            coverHits(0, 0, 0, (a, b, c) => {
                const n = fillFree(0, a, b, c);
                for (const p of chosen) if (p) p.n += n;
                total += n;
            });
        } else {
            // Uniform sampling: pick a hit assignment by weight, fill the rest at random, reject overlaps.
            const starts = [];
            let weight = 0;
            coverHits(0, 0, 0, (a, b, c) => {
                weight += freeCombos();
                starts.push({ upTo: weight, a, b, c, chosen: chosen.slice() });
            });
            const rand = rng(board.cells.reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7));
            for (let t = 0; t < MAX_TRIES && total < SAMPLES; t++) {
                const r = rand() * weight;
                let lo = 0;
                for (let hi = starts.length - 1; lo < hi;) {
                    const mid = (lo + hi) >> 1;
                    if (starts[mid].upTo > r) hi = mid; else lo = mid + 1;
                }
                let { a, b, c } = starts[lo];
                const pick = starts[lo].chosen.slice();
                let ok = true;
                for (let s = 0; ok && s < lists.length; s++) {
                    if (pick[s]) continue;
                    const p = lists[s][(rand() * lists[s].length) | 0];
                    if ((p.a & a) | (p.b & b) | (p.c & c)) { ok = false; break; }
                    pick[s] = p;
                    a |= p.a; b |= p.b; c |= p.c;
                }
                if (!ok) continue;
                for (const p of pick) p.n++;
                total++;
            }
        }
        if (!total) return null;

        const chance = new Array(board.cells.length).fill(0);
        for (const l of lists) for (const p of l) if (p.n) for (const i of p.at) chance[i] += p.n;
        let best = -1;
        chance.forEach((n, i) => {
            chance[i] = n / total;
            if (board.cells[i] === 'open' && (best < 0 || chance[i] > chance[best])) best = i;
        });
        return { chance, best, exact };
    }

    // The game never put a shape in the last column in 32 logged boards (random would fill ~39
    // squares there), so skip it unless this board shows otherwise.
    function solveSkippingLastColumn(board) {
        if (!board.lastColumnUsed) {
            const cells = board.cells.map((c, i) => (i % board.width === board.width - 1 ? 'blocked' : c));
            const res = solve({ ...board, cells });
            if (res) return { ...res, skipped: true };
        }
        return solve(board);
    }

    // Dusted-only shape the server leaves out of possible_shapes. Directions are from the game's CSS.
    const EXTRA_SHAPES = [{
        type: 'magical_hat',
        maps: {
            default: [[0, 1, 1, 0], [0, 1, 1, 0], [1, 1, 1, 1]],
            down: [[1, 1, 1, 1], [0, 1, 1, 0], [0, 1, 1, 0]],
            right: [[1, 0, 0], [1, 1, 1], [1, 1, 1], [1, 0, 0]],
            left: [[0, 0, 1], [1, 1, 1], [1, 1, 1], [0, 0, 1]],
        },
    }];

    // Server game object -> solver board. `value` is the 1-based square number the DOM uses.
    function toBoard(game) {
        const rows = game.board_rows.map((r) => r.data);
        const tiles = rows.flat();
        const known = Object.values(game.possible_shapes).concat(EXTRA_SHAPES);
        const left = game.rewards.filter((r) => r.status !== 'complete');
        const shapes = left.map((r) => known.find((s) => s.type === r.type));
        return {
            width: rows[0].length,
            height: rows.length,
            lastColumnUsed: rows.some((r) => ['hit', 'complete'].includes(r.at(-1).status)),
            index: tiles.map((t) => String(t.value)),
            cells: tiles.map((t) => (t.status === 'available' ? 'open' : t.status === 'hit' ? 'hit' : 'blocked')),
            shapes,
            unknown: left.filter((r, i) => !shapes[i]).map((r) => r.name || r.type),
        };
    }

    // ---- Study log (no DOM) ----

    const VERSION = '1.0.3';
    const LOG_BOARDS = 100;   // logging turns itself off after this many finished boards
    const newLog = () => ({ on: false, left: 0, boards: [] });
    const TILE = { available: '.', miss: 'm', hit: 'H', complete: 'C' };

    function turnLog(log, on) {
        log.on = on;
        if (on) log.left = LOG_BOARDS;
        // Throws made while off must not be matched to an old hint.
        const open = log.boards.at(-1);
        if (open && !open.done) open.next = null;
    }

    // Adds what changed since the last response. `next` is the hint now on screen:
    // { best, pct: { [square]: percent } }. Returns true if the log changed.
    function record(log, game, next, now) {
        if (!log.on) return false;
        const tiles = game.board_rows.flatMap((r) => r.data);
        const grid = tiles.map((t) => TILE[t.status] || '?').join('');
        const shapes = game.rewards.map((r) => r.type).join(',');
        const layout = () => tiles.filter((t) => t.shape).map((t) => [t.shape, t.map_type, t.value]);
        let b = log.boards.at(-1);

        const same = b && b.shapes === shapes && b.dusted === !!game.is_upgraded;
        if (b && b.done && game.is_complete && same && JSON.stringify(b.layout) === JSON.stringify(layout())) return false;
        if (!b || b.done || !same) {
            // `start` shows whether the board was already part-played.
            b = { v: VERSION, begun: now, dusted: !!game.is_upgraded, shapes, start: grid, grid, throws: [], done: false };
            log.boards.push(b);
        } else {
            // A late response from before the last throw.
            if ([...b.grid].some((c, i) => c !== '.' && grid[i] === '.')) return false;
            const thrown = tiles.filter((t, i) => b.grid[i] === '.' && grid[i] !== '.');
            for (const t of thrown) {
                const h = b.next;
                // [square, result, its %, recommended square, recommended %, throws seen at once if over 1]
                const row = [t.value, TILE[t.status] || '?', h ? h.pct[t.value] : null, h ? h.best : null, h ? h.pct[h.best] : null];
                if (thrown.length > 1) row.push(thrown.length);
                b.throws.push(row);
            }
            b.grid = grid;
        }
        b.next = next;
        if (game.is_complete) {
            b.done = true;
            b.ended = now;
            b.layout = layout();
            delete b.next;
            log.left--;
            if (log.left <= 0) log.on = false;
        }
        return true;
    }

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = { solve, solveSkippingLastColumn, toBoard, newLog, turnLog, record, LOG_BOARDS };
        return;
    }

    // ---- Page ----

    let hints = {};   // data-index -> { text, best }
    let note = '';    // shown above the shape list when there are no hints

    const LOG_KEY = 'mhSnowballShowdownLog';
    let lastGame = null;
    let lastNext = null;
    let logError = false;

    // Read fresh each time, so two open tabs share one log.
    function loadLog() {
        try { return JSON.parse(localStorage.getItem(LOG_KEY)) || newLog(); } catch { return newLog(); }
    }
    function saveLog(log) {
        try { localStorage.setItem(LOG_KEY, JSON.stringify(log)); logError = false; } catch { logError = true; }
    }
    function logBoard() {
        const log = loadLog();
        if (record(log, lastGame, lastNext, Date.now())) saveLog(log);
    }

    function ingest(game) {
        if (!game || !Array.isArray(game.board_rows)) return;
        lastGame = game;
        lastNext = null;
        hints = {};
        note = '';
        try {
            if (game.is_active && !game.is_complete) {
                const board = toBoard(game);
                const res = board.unknown.length ? null : solveSkippingLastColumn(board);
                if (res) {
                    lastNext = { best: Number(board.index[res.best]), pct: {} };
                    board.cells.forEach((c, i) => {
                        if (c !== 'open') return;
                        lastNext.pct[board.index[i]] = Math.round(res.chance[i] * 1000) / 10;
                        let pct = Math.round(res.chance[i] * 100);
                        // Only a full count can promise a certain hit or miss.
                        if (pct === 100 && !(res.exact && res.chance[i] === 1)) pct = 99;
                        const text = pct === 0 && !(res.exact && res.chance[i] === 0 && !(res.skipped && i % board.width === board.width - 1)) ? '<1%' : pct + '%';
                        hints[board.index[i]] = { text, best: i === res.best };
                    });
                } else {
                    note = board.unknown.length
                        ? `No hints: the helper doesn't know the ${board.unknown.join(' or ')} yet.`
                        : 'No hints: nothing the helper knows fits this board.';
                }
            }
        } catch (e) {
            hints = {};
            note = "No hints: the helper couldn't read this board.";
            console.warn('[Snowball Showdown Helper]', e);
        }
        try { logBoard(); } catch (e) { console.warn('[Snowball Showdown Helper] log', e); }
        scheduleRender();
    }

    // Hook XHR (jQuery ajax): every response carries the full board.
    const origOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
        if (ENDPOINT.test(String(url))) {
            this.addEventListener('load', () => {
                let data;
                try { data = JSON.parse(this.responseText); } catch { return; }
                ingest(data.snowball_showdown_game);
            });
        }
        return origOpen.apply(this, arguments);
    };

    function renderNote() {
        const legend = document.querySelector('.snowballShowdownView-rewardsContainer');
        let el = document.querySelector('.mhsb-note');
        if (!note || !legend) { if (el) el.remove(); return; }
        if (!el || el.nextElementSibling !== legend) {
            if (el) el.remove();
            el = document.createElement('div');
            el.className = 'mhsb-note';
            legend.before(el);
        }
        if (el.textContent !== note) el.textContent = note;
    }

    function renderLogBar() {
        const legend = document.querySelector('.snowballShowdownView-rewardsContainer');
        if (!legend) return;
        let bar = document.querySelector('.mhsb-log');
        if (!bar || bar.previousElementSibling !== legend) {
            if (bar) bar.remove();
            bar = document.createElement('div');
            bar.className = 'mhsb-log';
            const label = document.createElement('span');
            const button = document.createElement('button');
            button.type = 'button';
            button.addEventListener('click', (event) => {
                event.preventDefault();
                const log = loadLog();
                turnLog(log, !log.on);
                saveLog(log);
                if (log.on && lastGame) logBoard();
                render();
            });
            bar.append(label, button);
            legend.after(bar);
        }
        const log = loadLog();
        const done = log.boards.filter((b) => b.done).length;
        const saved = `${done} finished board${done === 1 ? '' : 's'} saved`;
        const text = logError ? "Study log: couldn't save, browser storage is full"
            : log.on ? `Study log is on: ${saved}, stops after ${log.left} more`
                : `Study log is off: ${saved}`;
        const [label, button] = bar.children;
        if (label.textContent !== text) label.textContent = text;
        const action = log.on ? 'Turn off' : 'Turn on';
        if (button.textContent !== action) button.textContent = action;
    }

    function render() {
        renderNote();
        renderLogBar();
        for (const el of document.querySelectorAll('.snowballShowdownView-layer.tiles .snowballShowdownView-board-row-cell[data-index]')) {
            const hint = hints[el.dataset.index];
            let tag = el.querySelector(':scope > .mhsb-hint');
            if (!hint) { if (tag) tag.remove(); continue; }
            if (!tag) {
                tag = document.createElement('div');
                tag.className = 'mhsb-hint';
                el.appendChild(tag);
            }
            const text = hint.best ? 'THROW\n' + hint.text : hint.text;
            if (tag.textContent !== text) tag.textContent = text;
            tag.classList.toggle('mhsb-best', hint.best);
        }
    }

    let pending = false;
    function scheduleRender() {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => { pending = false; render(); });
    }

    function start() {
        const s = document.createElement('style');
        s.textContent = `
            .mhsb-hint { position:absolute; right:3px; bottom:3px; z-index:5; pointer-events:none; white-space:pre;
                background:rgba(10,40,80,.75); color:#fff; font:bold 11px/1.2 sans-serif; text-align:center;
                padding:1px 4px; border-radius:4px; }
            .mhsb-hint.mhsb-best { inset:2px; display:flex; align-items:center; justify-content:center;
                background:rgba(10,70,30,.85); border:3px solid #3dff7a; box-shadow:0 0 12px #3dff7a; color:#3dff7a; }
            .mhsb-note { background:#fff3cd; color:#5c4400; font:bold 12px/1.3 sans-serif; text-align:center; padding:6px; }
            .mhsb-log { display:flex; align-items:center; justify-content:space-between; padding:6px 10px;
                background:#eef4fb; color:#234; font:12px/1.3 sans-serif; }
            .mhsb-log button { cursor:pointer; font:bold 12px sans-serif; padding:3px 10px; }
        `;
        document.head.appendChild(s);
        // The game redraws the board on open and new game, which drops the tags.
        new MutationObserver(scheduleRender).observe(document.body, { childList: true, subtree: true });
        scheduleRender();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
