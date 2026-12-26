// Solver checks + simulated games. Run: node games/mousehunt/dev/test-snowball-solver.js [games]
const assert = require('node:assert');
const { solve, solveSkippingLastColumn, toBoard, newLog, turnLog, record, LOG_BOARDS } = require('../mousehunt-snowball-showdown-helper.user.js');

// Shape maps as served by snowball_showdown.php (2026-12-27).
const SHAPES = {
    candy_cane: [[[1,1],[1,1],[1],[1]], [[1,1],[1,1],[0,1],[0,1]], [[0,0,1,1],[1,1,1,1]], [[1,1],[1,1,1,1]],
        [[1,1,1,1],[0,0,1,1]], [[1,1,1,1],[1,1]], [[1],[1],[1,1],[1,1]], [[0,1],[0,1],[1,1],[1,1]]],
    holiday_tree: [[[0,1,0],[1,1,1],[1,1,1]], [[1,1],[1,1,1],[1,1]], [[0,1,1],[1,1,1],[0,1,1]]],
    small_gift: [[[1,1],[1,1]]],
    large_gift: [[[1,1],[1,1],[1,1]], [[1,1,1],[1,1,1]]],
    yule_log: [[[1,1,1,1,1]], [[1],[1],[1],[1],[1]]],
    star: [[[0,1,0],[1,1,1],[0,1]]],
    scarf: [[[0,1,1],[1,1,0]], [[1,0],[1,1],[0,1]], [[1,1,0],[0,1,1]], [[0,1],[1,1],[1,0]]],
    wreath: [[[1,1,1],[1,0,1],[1,1,1]]],
    candle: [[[0,1,0],[0,1,0],[1,1,1]], [[1,0,0],[1,1,1],[1,0,0]], [[0,0,1],[1,1,1],[0,0,1]], [[1,1,1],[0,1,0],[0,1,0]]],
    cookie: [[[1,1],[1,0],[1,1]], [[1,1],[0,1],[1,1]], [[1,0,1],[1,1,1]], [[1,1,1],[1,0,1]]],
    magical_hat: [[[0,1,1,0],[0,1,1,0],[1,1,1,1]], [[1,1,1,1],[0,1,1,0],[0,1,1,0]],
        [[1,0,0],[1,1,1],[1,1,1],[1,0,0]], [[0,0,1],[1,1,1],[1,1,1],[0,0,1]]],
};
const W = 11, H = 6;
// The server never lists the hat, so the script has to know it.
const possible_shapes = Object.fromEntries(Object.entries(SHAPES).filter(([type]) => type !== 'magical_hat').map(([type, m]) => [type, { type, maps: { ...m } }]));
const game = (types, status = {}, done = []) => ({
    possible_shapes,
    rewards: types.map((type) => ({ type, status: done.includes(type) ? 'complete' : '' })),
    board_rows: Array.from({ length: H }, (_, y) => ({
        data: Array.from({ length: W }, (_, x) => ({ value: y * W + x + 1, status: status[y * W + x + 1] || 'available' })),
    })),
});

function placements(type) {
    const out = [];
    for (const m of SHAPES[type]) {
        const cells = m.flatMap((r, y) => r.flatMap((v, x) => (v ? [[y, x]] : [])));
        for (let y0 = 0; y0 < H; y0++) for (let x0 = 0; x0 < W; x0++) {
            if (cells.every(([y, x]) => y0 + y < H && x0 + x < W)) out.push(cells.map(([y, x]) => (y0 + y) * W + x0 + x + 1));
        }
    }
    return out;
}

// Independent brute force, to compare with the solver.
function brute(types, status) {
    const hits = Object.keys(status).filter((k) => status[k] === 'hit').map(Number);
    const n = new Array(W * H).fill(0);
    let total = 0;
    (function go(k, used) {
        if (k === types.length) {
            if (!hits.every((h) => used.includes(h))) return;
            total++;
            for (const v of used) n[v - 1]++;
            return;
        }
        for (const p of placements(types[k])) {
            if (p.some((v) => used.includes(v) || (status[v] && status[v] !== 'hit'))) continue;
            if (p.every((v) => status[v] === 'hit')) continue;
            go(k + 1, used.concat(p));
        }
    })(0, []);
    return n.map((v) => v / total);
}
for (const [types, status] of [
    [['small_gift', 'wreath'], {}],
    [['scarf', 'candle'], { 30: 'miss', 28: 'hit' }],
    [['candle', 'star', 'wreath'], { 28: 'hit', 29: 'hit', 40: 'miss', 52: 'hit' }],
]) {
    const got = solve(toBoard(game(types, status)));
    const want = brute(types, status);
    assert(got.exact);
    got.chance.forEach((c, i) => assert(Math.abs(c - want[i]) < 1e-9, `${types} square ${i + 1}: ${c} vs ${want[i]}`));
}

// The user's live board from 2026-12-27.
const live = { 14: 'complete', 23: 'complete', 24: 'complete', 25: 'complete', 36: 'complete', 26: 'miss', 35: 'miss' };
const r = solve(toBoard(game(['candle', 'candy_cane', 'holiday_tree', 'wreath'], live, ['candle'])));
assert(r.exact && [30, 41].includes(r.best) && Math.round(r.chance[r.best] * 100) === 64);

// Dusted board with the hat, live 2026-12-27.
const dusted = toBoard(game(['large_gift', 'magical_hat', 'small_gift', 'yule_log'], { 13: 'miss', 25: 'miss', 35: 'hit' }));
assert.deepStrictEqual(dusted.unknown, []);
assert(solve(dusted));

// A shape nobody knows is named, not crashed on.
assert.deepStrictEqual(toBoard(game(['wreath', 'mystery'])).unknown, ['mystery']);

// Boards no layout fits give null.
assert.strictEqual(solve(toBoard(game(['wreath'], Object.fromEntries(Array.from({ length: 66 }, (_, i) => [i + 1, 'miss']))))), null);
console.log('solver matches brute force');

// Last column: skipped by default, used again once this board shows it is in play.
{
    const col = (r) => r.chance.filter((_, i) => i % W === W - 1);
    const types = ['small_gift', 'yule_log'];
    const plain = solveSkippingLastColumn(toBoard(game(types)));
    assert(plain.skipped && col(plain).every((c) => c === 0));
    for (const s of ['hit', 'complete']) {
        const used = solveSkippingLastColumn(toBoard(game(types, { 33: s })));
        assert(!used.skipped && col(used).some((c) => c > 0));
    }
    // Only the last two columns are left, so the gift must reach into the last one.
    const status = {};
    for (let v = 1; v <= W * H; v++) if ((v - 1) % W < W - 2) status[v] = 'miss';
    const forced = solveSkippingLastColumn(toBoard(game(['small_gift'], status)));
    assert(forced && !forced.skipped);
    console.log('last column ok');
}

// ---- Study log ----
{
    const types = ['small_gift', 'wreath'];
    const hint = { best: 1, pct: { 1: 80, 2: 60, 5: 10 } };
    const log = newLog();
    assert.strictEqual(record(log, game(types), hint, 1), false);   // off by default
    turnLog(log, true);
    record(log, game(types), hint, 1);
    record(log, game(types, { 1: 'hit' }), hint, 2);
    record(log, game(types, { 1: 'hit' }), hint, 3);                 // same state again (second tab)
    record(log, game(types), hint, 4);                               // late response
    record(log, game(types, { 1: 'hit', 5: 'miss' }), hint, 5);
    assert.deepStrictEqual(log.boards[0].throws, [[1, 'H', 80, 1, 80], [5, 'm', 10, 1, 80]]);

    turnLog(log, false);
    assert.strictEqual(record(log, game(types, { 1: 'hit', 5: 'miss', 2: 'hit' }), hint, 6), false);
    turnLog(log, true);
    record(log, game(types, { 1: 'hit', 5: 'miss', 2: 'hit' }), hint, 7);
    assert.deepStrictEqual(log.boards[0].throws.at(-1), [2, 'H', null, null, null]);

    const over = game(types, { 1: 'complete', 5: 'miss', 2: 'complete', 12: 'complete' });
    over.is_complete = true;
    over.board_rows[0].data[0].shape = 'small_gift';
    over.board_rows[0].data[0].map_type = 'default';
    record(log, over, null, 8);
    record(log, over, null, 9);
    assert.strictEqual(log.boards.length, 1);
    assert.deepStrictEqual(log.boards[0].layout, [['small_gift', 'default', 1]]);
    assert.strictEqual(log.left, LOG_BOARDS - 1);

    record(log, game(types), hint, 10);                              // next board, same shapes
    assert.strictEqual(log.boards.length, 2);
    log.left = 1;
    record(log, over, null, 11);
    assert.strictEqual(log.on, false);                               // stops by itself
    console.log('study log ok');
}

const pick = (a) => a[(Math.random() * a.length) | 0];
const N = Number(process.argv[2] || 100);
const misses = [], times = [];
let sampled = 0;
for (let g = 0; g < N; g++) {
    let truth;
    do {
        const types = Object.keys(SHAPES).sort(() => Math.random() - 0.5).slice(0, 4);
        const inPlay = (at) => at.every((v) => v % W !== 0);
        truth = types.map((type) => ({ type, at: pick(placements(type).filter(inPlay)) }));
    } while (new Set(truth.flatMap((t) => t.at)).size !== truth.flatMap((t) => t.at).length);
    const status = {}, done = [];
    let miss = 0;
    while (done.length < 4) {
        const t0 = performance.now();
        const res = solveSkippingLastColumn(toBoard(game(truth.map((t) => t.type), status, done)));
        times.push(performance.now() - t0);
        assert(res, 'true layout was ruled out');
        if (!res.exact) sampled++;
        const v = res.best + 1;
        assert(!status[v], 'recommended a used square');
        const owner = truth.find((t) => t.at.includes(v));
        if (res.exact && res.chance[res.best] === 1) assert(owner, 'a certain hit missed');
        status[v] = owner ? 'hit' : 'miss';
        if (!owner) { miss++; continue; }
        if (owner.at.every((c) => status[c])) { done.push(owner.type); owner.at.forEach((c) => { status[c] = 'complete'; }); }
    }
    misses.push(miss);
}
misses.sort((a, b) => a - b); times.sort((a, b) => a - b);
console.log({ games: N, meanMisses: misses.reduce((a, b) => a + b) / N, medianMisses: misses[N >> 1], maxMisses: misses[N - 1],
    solves: times.length, sampled, medianMs: Math.round(times[times.length >> 1]), p99Ms: Math.round(times[(times.length * 0.99) | 0]), maxMs: Math.round(times.at(-1)) });
