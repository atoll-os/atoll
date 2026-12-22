// The shade between collapsed and expanded as plain maths, without Clutter (plan: docs/plans/shade-collapse.md, decision 7,
// #115): where every item of the quick settings' grid stands at an `expansion` from 0 (one row of round buttons) to 1 (the
// grid). A pure function of the expansion, so it follows the finger, turns round half way and can be caught.
//
// The tiles of the collapsed row are the grid's own first tiles. They travel in two overlapping moves, because on straight
// lines they would run through each other (the third tile goes left, the second one right):
//   1  the rows part: the tiles drop to their rows' distances. The lowest one hangs on the sheet's edge, under the finger;
//   2  once the rows are clear of each other, each tile slides to its column and widens, while the block of tiles moves
//      down as a whole and what is above it (the system row, the sliders) comes in with it from the top edge.
// Within a row the order never changes and both ends of the way are free of overlaps, so every step between is. What is not
// in the row keeps its distance to the tiles and is uncovered by the edges of the sheet.

// the collapsed row holds this many buttons at least and at most
export const ROW_MIN = 4;
export const ROW_MAX = 8;
// the least space between two buttons of the row: the theme's $base_padding (gnome-shell-sass/_common.scss, 6px)
export const ROW_SPACING = 6;
// from the second page the pages slide back to the first over this part of the collapsing
const PAGE_SLIDE = 0.5;
// the tiles have their width when this much of their part of the way is done: their titles need the rest to come in
const SLIDE_BY = 0.85;
// an item begins to show once this much of it is inside the grid. It may stand out of the grid into the margins, so it is
// still faint while an edge cuts it
const UNCOVERED_FROM = 0.4;
// the window items show in grows to its margins over this part of the expansion (collapsed it is the row alone)
const MARGIN_OVER = 0.1;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => t >= 1 ? b : a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
// 0 up to FROM, 1 from TO on, straight between
export const ramp = (v, from, to) => to > from ? clamp((v - from) / (to - from), 0, 1) : Number(v >= to);

// How many buttons fit in a row WIDTH wide, each BUTTON square, with at least SPACING between them, clamped to 4 to 8.
export function rowCount(width, button, spacing = ROW_SPACING) {
    if (!(button > 0))
        return ROW_MIN;
    return clamp(Math.floor((width + spacing) / (button + spacing)), ROW_MIN, ROW_MAX);
}

// the page the sheet shows while it collapses from PAGE (a fraction while the pages slide): the first one from half way on,
// or from where the tiles' rows begin to close up (CLEARED), so that no page slides through a row
export function pageAt(page, expansion, cleared = 0) {
    return page * ramp(expansion, Math.max(1 - PAGE_SLIDE, cleared), 1);
}

// The two moves' progress at EXPANSION. ROWS as in morph(), RANGE the px the sheet grows by.
//   part   0 to 1, how far the tiles' rows have parted
//   shift  0 to 1, how far the block of tiles has moved down to its place
//   slide  0 to 1, how far each tile is on its way to its column and its width
//   cleared  the expansion at which the rows are clear of each other
function progress(tileRows, size, range, expansion) {
    if (expansion >= 1)
        return {part: 1, shift: 1, slide: 1, cleared: 0};
    const way = tileRows.length ? tileRows.at(-1).top - tileRows[0].top : 0;
    // the lowest row falls as fast as the sheet grows, until it has its distance
    const parted = clamp(way / Math.max(1, range), 0, 1);
    let clear = 0;
    for (let i = 1; i < tileRows.length; i++)
        clear = Math.max(clear, size / Math.max(1, tileRows[i].top - tileRows[i - 1].top));
    const cleared = Math.min(clear, 1) * parted;
    const t = ramp(expansion, parted, 1);
    return {
        cleared,
        part: parted > 0 ? clamp(expansion / parted, 0, 1) : 1,
        // never ahead of the straight line: that one ends on the sheet's edge
        shift: t * (1 + t) / 2,
        slide: smooth(ramp(expansion, cleared, cleared + (1 - cleared) * SLIDE_BY)),
    };
}

// Where everything stands at EXPANSION.
//   rows       the expanded grid's rows, top to bottom: {top, height, page, cells: [{x, width, slot}]}; page is null for a
//              row that is on every page; slot is the cell's place in the collapsed row, -1 for none
//   width      the grid's; size: a round button's side; count: the places of the collapsed row; spacing: between columns
//   range      the px the sheet grows by from collapsed to expanded
//   page       the page shown expanded; margin: {top, bottom}, the free space over and under the grid it may show in
// Returns {top, bottom: the window the items show in; rows: [[{x, y, width, height, opacity, reveal}]]}. reveal is how far a
// tile is on its way from the round button (0) to the tile (1).
export function morph({rows, width, size, count, spacing, range, expansion, page = 0, margin = {top: 0, bottom: 0}}) {
    const e = clamp(expansion, 0, 1);
    const tileRows = rows.filter(row => row.cells.some(c => c.slot >= 0));
    const {part, shift, slide, cleared} = progress(tileRows, size, range, e);
    const blockTop = tileRows[0]?.top ?? 0;
    const shownPage = pageAt(page, e, cleared);
    const step = (width - size) / Math.max(1, count - 1);
    const margins = ramp(e, 0, MARGIN_OVER);
    const window = {top: -margin.top * margins, bottom: size + e * range + margin.bottom * margins};

    const frames = rows.map(row => {
        const inBlock = tileRows.includes(row);
        const offset = row.page === null ? 0 : (row.page - shownPage) * width;
        const y = (row.top - blockTop) * (inBlock ? part : 1) + blockTop * shift;
        const height = inBlock ? lerp(size, row.height, slide) : row.height;
        const cells = row.cells.map(({x, width: w, slot}) => slot < 0 ? {x, width: w, reveal: 1, opacity: 1} : {
            x: lerp(step * slot, x, slide), width: lerp(size, w, slide), reveal: slide, opacity: 1,
        });
        if (inBlock && slide < 1) {
            // what shares a row with the row's tiles gets the room they leave, and shows when that is enough
            row.cells.forEach((cell, i) => {
                if (cell.slot >= 0)
                    return;
                // the row's nearest tiles before and after it
                const before = cells[row.cells.findLastIndex((c, j) => j < i && c.slot >= 0)];
                const after = cells[row.cells.findIndex((c, j) => j > i && c.slot >= 0)];
                const left = Math.max(cell.x, before ? before.x + before.width + spacing : 0);
                const right = Math.min(cell.x + cell.width, after ? after.x - spacing : width);
                const room = Math.max(size, right - left);
                cells[i] = {
                    x: after ? left : right - room, width: room,
                    reveal: ramp(room, size, cell.width), opacity: ramp((right - left) / cell.width, 0.6, 1),
                };
            });
        }
        // how much of the row the grid uncovers
        const uncovered = (Math.min(y + height, size + e * range) - Math.max(y, 0)) / Math.max(1, height);
        const opacity = e >= 1 || inBlock ? 1 : e <= 0 ? 0 : ramp(uncovered, UNCOVERED_FROM, 1);
        return cells.map(c => ({...c, x: c.x + offset, y, height, opacity: c.opacity * opacity}));
    });
    return {...window, rows: frames};
}
