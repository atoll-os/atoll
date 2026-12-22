// shade-geometry.sh's script: shell-atoll/shademorph.js on gjs alone, no shell. The rules hold for grids of many shapes, not
// only for the 6T's: portrait and landscape, with and without sliders, few and many tiles, a high row, two pages.
//
//   A  both ends are the resting states: round buttons spread over the width, and the grid's own boxes
//   B  every item's way is monotonic: it never turns back while the finger goes on
//   C  no two items that show overlap, at any step, also while the second page leaves
//   D  nothing that shows is outside the grid but for its margins; the row's tiles are never cut
//   E  the row's tiles are fully there at every step; the others fade by how far they are uncovered, without a jump
//   F  the lowest tile hangs on the grid's edge at first: it moves with the finger
//   G  how many buttons a width gives
import GLib from 'gi://GLib';

import {morph, pageAt, rowCount} from '../shell-atoll/shademorph.js';

let failures = 0;
function check(name, bad) {
    console.log(`  ${bad.length ? 'FAIL' : 'PASS'} ${name}${bad.length ? ` (${bad.length}: ${bad.slice(0, 3).join('; ')})` : ''}`);
    failures += bad.length ? 1 : 0;
}

const SPACING = 12;
const SIZE = 48;
const MARGIN = {top: 6, bottom: 16};
// a grid as ShadeLayout gives it. HEAD: heights of the rows above the tiles; LEAD: how many columns the system row leaves
// free for tiles; ROWHEIGHT: of the tiles' second row
function grid({width, columns, tiles, head = [], lead = 0, perPage, dots = 44, rowHeight = SIZE}) {
    const column = Math.floor((width - (columns - 1) * SPACING) / columns);
    const count = Math.min(rowCount(width, SIZE), 99);
    const cell = (i, span = 1) => ({x: i * (column + SPACING), width: column * span + SPACING * (span - 1)});
    const rows = [];
    let y = 0;
    let next = 0;
    const slot = () => next < count ? next++ : (next++, -1);
    for (const height of head) {
        rows.push({top: y, height, page: null, cells: [{...cell(0, columns), slot: -1}]});
        y += height + SPACING;
    }
    if (lead) {
        const cells = [{...cell(0, columns - lead), slot: -1}];
        for (let i = 0; i < lead; i++)
            cells.push({...cell(columns - lead + i), slot: slot()});
        rows.push({top: y, height: SIZE, page: null, cells});
        y += SIZE + SPACING;
    }
    let end = y;
    for (let page = 0; next < tiles; page++) {
        let top = y;
        for (let r = 0; r < perPage && next < tiles; r++) {
            const cells = [];
            for (let c = 0; c < columns && next < tiles; c++)
                cells.push({...cell(c), slot: slot()});
            const height = page === 0 && r === 1 ? rowHeight : SIZE;
            rows.push({top, height, page, cells});
            top += height + SPACING;
        }
        end = Math.max(end, top);
    }
    if (dots)
        rows.push({top: end, height: dots, page: null, cells: [{x: 0, width, slot: -1}]});
    const height = dots ? end + dots : end - SPACING;
    // without tiles there is no row
    const size = tiles ? SIZE : 0;
    return {rows, width, size, count, spacing: SPACING, range: Math.max(1, height - size), margin: MARGIN};
}

const GRIDS = {
    'the 6T': grid({width: 328, columns: 2, tiles: 11, head: [38, 28, 28], perPage: 4}),
    'without sliders': grid({width: 328, columns: 2, tiles: 8, head: [38], perPage: 4}),
    'nothing above': grid({width: 328, columns: 2, tiles: 7, perPage: 4}),
    'the row\'s tiles only, over the lock screen': grid({width: 328, columns: 2, tiles: 6, head: [38], perPage: 4, dots: 0}),
    'three tiles': grid({width: 328, columns: 2, tiles: 3, head: [38, 28], perPage: 4}),
    'five to a row': grid({width: 280, columns: 2, tiles: 9, head: [38], perPage: 4}),
    'a high row': grid({width: 328, columns: 2, tiles: 11, head: [38, 28], perPage: 4, rowHeight: 70}),
    'landscape': grid({width: 748, columns: 4, tiles: 12, lead: 2, perPage: 2}),
    'landscape, no system row': grid({width: 748, columns: 4, tiles: 13, perPage: 2}),
    'one tile': grid({width: 328, columns: 2, tiles: 1, head: [38], perPage: 4}),
    'no tiles': grid({width: 328, columns: 2, tiles: 0, head: [38, 28], perPage: 4}),
};
const STEPS = 400;
const EPS = 1e-6;
const SEEN = 0.02;
// an edge may still cut what is not more than this visible
const FAINT = 0.75;

const [ends, ways, overlaps, outside, cut, jumps, hang, pages] = [[], [], [], [], [], [], [], []];
for (const [name, g] of Object.entries(GRIDS)) {
    const pagesHere = Math.max(...g.rows.map(r => r.page ?? 0));
    for (let page = 0; page <= pagesHere; page++) {
        const at = e => morph({...g, expansion: e, page});
        const all = Array.from({length: STEPS + 1}, (_, i) => at(i / STEPS));
        const where = `${name}${page ? `, from page ${page + 1}` : ''}`;
        const step = (g.width - SIZE) / (g.count - 1);

        g.rows.forEach((row, r) => row.cells.forEach((cell, c) => {
            const first = all[0].rows[r][c];
            const last = all.at(-1).rows[r][c];
            const x = cell.x + ((row.page ?? page) - page) * g.width;
            if (last.x !== x || last.y !== row.top || last.width !== cell.width || last.height !== row.height || last.opacity !== 1 ||
                last.reveal !== 1)
                ends.push(`${where}: expanded ${r}/${c} ${JSON.stringify(last)}`);
            if (cell.slot >= 0 ? first.x !== step * cell.slot || first.y !== 0 || first.width !== SIZE || first.height !== SIZE ||
                first.opacity !== 1 || first.reveal !== 0 : first.opacity !== 0)
                ends.push(`${where}: collapsed ${r}/${c} ${JSON.stringify(first)}`);
            for (const key of ['x', 'y', 'width', 'height', 'opacity', 'reveal']) {
                // sideways the pages' own move adds to it: from the second page the way to the row is not a straight one;
                // what leaves with the second page is uncovered by one edge while the other covers it
                if (page && ['x', 'width'].includes(key))
                    continue;
                const signs = new Set();
                for (let i = 1; i <= STEPS; i++) {
                    const d = all[i].rows[r][c][key] - all[i - 1].rows[r][c][key];
                    if (Math.abs(d) > 1e-4)
                        signs.add(Math.sign(d));
                    const {x: now, width: wide} = all[i].rows[r][c];
                    if (key === 'opacity' && Math.abs(d) > 0.12 && now < g.width && now + wide > 0)
                        jumps.push(`${where}: ${r}/${c} by ${d.toFixed(2)} at ${i / STEPS}`);
                }
                if (signs.size > 1)
                    ways.push(`${where}: ${key} of ${r}/${c}`);
            }
        }));

        all.forEach((frame, i) => {
            const e = i / STEPS;
            const seen = [];
            frame.rows.forEach((cells, r) => cells.forEach((f, c) => {
                const slot = g.rows[r].cells[c].slot;
                // on the page that is not shown
                if (f.opacity < SEEN || f.x >= g.width - EPS || f.x + f.width <= EPS)
                    return;
                seen.push({...f, name: `${r}/${c}`});
                if (page === 0 && (f.x < -EPS || f.x + f.width > g.width + EPS))
                    outside.push(`${where}: ${r}/${c} sideways at ${e}`);
                const over = Math.max(frame.top - f.y, f.y + f.height - frame.bottom);
                if (slot >= 0 && (f.y < -EPS || f.y + f.height > SIZE + e * g.range + EPS))
                    cut.push(`${where}: ${r}/${c} at ${e}`);
                else if (over > EPS && f.opacity > FAINT)
                    outside.push(`${where}: ${r}/${c} cut by ${over.toFixed(1)} px at opacity ${f.opacity.toFixed(2)}, ${e}`);
            }));
            for (let a = 0; a < seen.length; a++) {
                for (let b = a + 1; b < seen.length; b++) {
                    const [p, q] = [seen[a], seen[b]];
                    if (p.x + p.width > q.x + EPS && q.x + q.width > p.x + EPS && p.y + p.height > q.y + EPS && q.y + q.height > p.y + EPS)
                        overlaps.push(`${where}: ${p.name} and ${q.name} at ${e}`);
                }
            }
        });
    }
    if (pageAt(1, 0.5) !== 0 || pageAt(1, 1) !== 1)
        pages.push('pageAt');
    const tileRows = g.rows.filter(r => r.cells.some(c => c.slot >= 0));
    if (tileRows.length > 1) {
        const r = g.rows.indexOf(tileRows.at(-1));
        const y = morph({...g, expansion: 0.1}).rows[r].at(-1).y;
        if (Math.abs(y - 0.1 * g.range) > 0.01)
            hang.push(`${name}: ${y} of ${0.1 * g.range}`);
    }
}
check('A: collapsed and expanded are the resting states', ends);
check('B: every way is monotonic', ways);
check('C: nothing that shows overlaps', overlaps);
check('D: nothing that shows is outside the grid and its margins', outside);
check('D: the row\'s tiles are never cut', cut);
check('E: nothing appears at once', jumps);
check('F: the lowest tile moves with the finger at first', hang);
check('C: from another page the first one is back half way', pages);
check('G: the number of buttons follows the width', [[328, 6], [280, 5], [748, 8], [100, 4], [0, 4]]
    .filter(([w, n]) => rowCount(w, SIZE) !== n).map(([w]) => `${w}: ${rowCount(w, SIZE)}`));

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
    imports.system.exit(failures ? 1 : 0);
    return GLib.SOURCE_REMOVE;
});
