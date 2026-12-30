// The layout of the quick settings' grid while the shade is Atoll's (shadecollapse.js, #115): one layout manager places the
// shell's own tiles in both states and in between, by shademorph.js's maths. There are no stand-ins: a button of the
// collapsed row is the grid's tile, given a square of its height.
//
// ShadeLayout keeps the shell's contract: the `column-span` child property and the overlay placeholder. TileMorph shapes the
// inside of one tile while it is narrower than in the grid.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';

import {morph, ramp, rowCount, ROW_MIN} from './shademorph.js';
import {ROWS_PORTRAIT, paginate} from './shadepages.js';

const ShadeMeta = GObject.registerClass({
    Properties: {
        'column-span': GObject.ParamSpec.int('column-span', null, null, GObject.ParamFlags.READWRITE,
            -1, GLib.MAXINT32, 1),
    },
}, class ShadeMeta extends Clutter.LayoutMeta {});

// The grid's layout while the part is on: rows of N columns filled in child order, a child of span -1 the whole row; the
// overlay placeholder (the room an open tile menu takes) goes under the row of the open menu. The first tiles are the
// collapsed row. The spacing and the columns come from the grid's style, as the shell's layout reads them.
export const ShadeLayout = GObject.registerClass(class ShadeLayout extends Clutter.LayoutManager {
    // @onRow: other tiles stand in the collapsed row, or beside its tiles in the grid, than in the last frame (called while
    // allocating, before the tiles get their boxes)
    constructor(placeholder, {nColumns, rowSpacing, columnSpacing, onRow}) {
        super();
        this._placeholder = placeholder;
        this.nColumns = nColumns;
        this.rowSpacing = rowSpacing;
        this.columnSpacing = columnSpacing;
        this._onRow = onRow;
        this._shaped = [];
        this.expansion = 0;
        this.pagePos = 0;
        this.rowsPerPage = ROWS_PORTRAIT;
        // how many tiles the collapsed row has room for
        this.count = ROW_MIN;
        // set by the part: whether a child is a tile (a tile may stand on a page and in the collapsed row); the row of the
        // page dots; child -> TileMorph
        this.isTile = null;
        this.dotsRow = null;
        this.morphs = new Map();
        this._container = null;
        this._containerIds = [];
        // What the children gave, kept while only the expansion or the page changes: a frame asks for the grid's height six
        // times over. Anything that changes a child asks the grid for a new layout, and that forgets it. But an actor whose
        // request is already out does not say so again, so this is kept only while the grid has answered since its last
        // request: filled by clutter's own questions alone (_answering), and asked again after a move.
        this._measured = new Map();
        this._answering = false;
        this._moving = false;
    }

    vfunc_get_child_meta_type() {
        return ShadeMeta.$gtype;
    }

    vfunc_set_container(container) {
        this._containerIds.splice(0).forEach(id => this._container.disconnect(id));
        this._measured.clear();
        this._container = container;
        if (!container)
            return;
        this._containerIds.push(
            container.connect('style-changed', () => this._readStyle()),
            container.connect('queue-relayout', () => {
                if (!this._moving)
                    this._measured.clear();
            }));
    }

    _measure(key, measure) {
        if (this._measured.has(key))
            return this._measured.get(key);
        const value = measure();
        if (this._answering)
            this._measured.set(key, value);
        return value;
    }

    // one of clutter's questions: what is measured for it may be kept
    _answer(answer) {
        this._answering = true;
        try {
            return answer();
        } finally {
            this._answering = false;
        }
    }

    // another layout of the same children
    _move() {
        this._moving = true;
        this.layout_changed();
        this._moving = false;
        // the frame needs the height anyway, and clutter keeps it; from here on the grid tells of a changed child again
        this._container.get_preferred_height(this._container.width);
    }

    _readStyle() {
        const node = this._container.get_theme_node();
        let changed = false;
        for (const [name, field] of [['spacing-rows', 'rowSpacing'], ['spacing-columns', 'columnSpacing']]) {
            const [found, length] = node.lookup_length(name, false);
            if (found && this[field] !== length) {
                this[field] = length;
                changed = true;
            }
        }
        const [found, columns] = node.lookup_double('n-columns', false);
        if (found && this.nColumns !== columns) {
            this.nColumns = columns;
            changed = true;
        }
        if (changed)
            this.layout_changed();
    }

    setExpansion(expansion) {
        if (this.expansion === expansion)
            return;
        this.expansion = expansion;
        this._move();
    }

    setPagePos(pos) {
        if (this.pagePos === pos)
            return;
        this.pagePos = pos;
        this._move();
    }

    span(container, child) {
        const span = this.get_child_meta(container, child).column_span;
        return span === -1 ? this.nColumns : Math.clamp(span, 1, this.nColumns);
    }

    // the tiles of the collapsed row: the first shown ones
    rowTiles(container) {
        return this._measure('tiles', () => container.get_children().filter(c => c.visible && this.isTile?.(c)))
            .slice(0, this.count);
    }

    // the tiles that change their width on the way: those of the collapsed row and what shares a row of the grid with them
    shapedTiles(container, rows = this.rows(container)) {
        const tiles = this.rowTiles(container);
        return rows.filter(row => row.some(c => tiles.includes(c))).flat();
    }

    // the side of the collapsed row's buttons: they are as high as the tiles, and round
    rowSize(container) {
        return this._measure(`row ${this.count}`, () => this._rowHeight(this.rowTiles(container)));
    }

    // the rows of the shown children in child order, apart from the overlay placeholder and the page dots' row
    rows(container) {
        const rows = [];
        let row = null;
        let used = 0;
        for (const child of container) {
            if (!child.visible || child === this._placeholder || child === this.dotsRow)
                continue;
            const span = this.span(container, child);
            if (!row || used + span > this.nColumns) {
                row = [];
                rows.push(row);
                used = 0;
            }
            row.push(child);
            used += span;
        }
        return rows;
    }

    _rowHeight(row) {
        return Math.max(0, ...row.map(c => c.get_preferred_height(-1)[1]));
    }

    // Where the rows go, top to bottom: single rows, then the tiles' pages (the rows of tiles only, cut into pages, at the
    // place of the first of them) with the dots' row under them. {blocks: [{row} or {pages}, or {dots}], count: pages}.
    plan(container) {
        const rows = this.rows(container);
        const paged = rows.filter(row => this.isTile && row.every(c => this.isTile(c)));
        const pages = paged.length ? paginate(paged, this.rowsPerPage) : null;
        const blocks = [];
        for (const row of rows) {
            if (!paged.includes(row))
                blocks.push({row});
            else if (row === paged[0])
                blocks.push({pages}, ...(this.dotsRow?.visible ? [{dots: this.dotsRow}] : []));
        }
        return {blocks, count: pages?.length ?? 1};
    }

    pageCount(container) {
        return this.plan(container).count;
    }

    // the page CHILD is on (0 for a child that is not on a page)
    pageOf(container, child) {
        const pages = this.plan(container).blocks.find(b => b.pages)?.pages ?? [];
        return Math.max(0, pages.findIndex(page => page.some(row => row.includes(child))));
    }

    // The expanded grid at WIDTH: {height, rows: [{top, height, page, children, cells: [{x, width}]}]}, a page's rows side by
    // side with the next page's (all as high as the highest page).
    _expanded(container, width) {
        return this._measure(width, () => this._placeRows(container, width));
    }

    _placeRows(container, width) {
        const [, overlay] = this._placeholder.get_preferred_height(width);
        const column = Math.floor((width - (this.nColumns - 1) * this.columnSpacing) / this.nColumns);
        const rows = [];
        // the rows of CHILDREN lists from TOP on, on PAGE; their end
        const add = (lists, top, page) => {
            let y = top;
            for (const children of lists) {
                const height = this._rowHeight(children);
                let index = 0;
                const cells = children.map(child => {
                    const span = this.span(container, child);
                    const cell = {x: index * (column + this.columnSpacing),
                        width: column * span + this.columnSpacing * (span - 1)};
                    index += span;
                    return cell;
                });
                rows.push({top: y, height, page, children, cells});
                y += height + this.rowSpacing;
                if (children.some(c => c.menu?.actor.visible))
                    y += overlay;
            }
            return Math.max(top, y - this.rowSpacing);
        };
        let y = 0;
        let end = 0;
        for (const {row, pages, dots} of this.plan(container).blocks) {
            if (pages) {
                end = Math.max(...pages.map((page, i) => add(page, y, i)));
            } else if (dots) {
                const height = dots.get_preferred_height(-1)[1];
                rows.push({top: y, height, page: null, children: [dots], cells: [{x: 0, width}]});
                end = y + height;
            } else {
                end = add([row], y, null);
            }
            y = end + this.rowSpacing;
        }
        return {height: end, rows};
    }

    // the grid's height expanded
    fullHeight(container, forWidth) {
        return this._expanded(container, forWidth).height;
    }

    // how much the grid grows from collapsed to expanded, in px
    range(container, forWidth) {
        return Math.max(1, this.fullHeight(container, forWidth) - this.rowSize(container));
    }

    // to whole pixels of the screen, not of the layout: at scale 3 a logical one is a visible step
    _snap(container, value) {
        const scale = container.get_resource_scale() || 1;
        return Math.round(value * scale) / scale;
    }

    vfunc_get_preferred_width(container, _forHeight) {
        let [min, nat] = [0, 0];
        for (const child of container) {
            if (child === this._placeholder || child === this.dotsRow)
                continue;
            const [cMin, cNat] = child.get_preferred_width(-1);
            const span = this.span(container, child);
            min = Math.max(min, cMin / span);
            nat = Math.max(nat, cNat / span);
        }
        const spacing = (this.nColumns - 1) * this.columnSpacing;
        return [min * this.nColumns + spacing, nat * this.nColumns + spacing];
    }

    vfunc_get_preferred_height(container, forWidth) {
        return this._answer(() => {
            const height = this._snap(container,
                this.rowSize(container) + this.range(container, forWidth) * this.expansion);
            return [height, height];
        });
    }

    vfunc_allocate(container, box) {
        this._answer(() => this._allocate(container, box));
    }

    _allocate(container, box) {
        const width = box.get_width();
        const [, overlay] = this._placeholder.get_preferred_height(width);
        this._placeholder.allocate_available_size(0, 0, width, overlay);

        if (this.rowTiles(container).length)
            this.count = rowCount(width, this.rowSize(container));
        const tiles = this.rowTiles(container);
        const size = this.rowSize(container);
        const {height, rows} = this._expanded(container, width);
        // not in an idle callback: those wait while frames are drawn, and the tiles would show cut for as long
        const shaped = this.shapedTiles(container, rows.map(row => row.children));
        if (shaped.length !== this._shaped.length || shaped.some((c, i) => c !== this._shaped[i])) {
            this._shaped = shaped;
            this._onRow?.();
        }
        const slots = new Map(tiles.map((tile, i) => [tile, i]));
        const frame = morph({
            rows: rows.map(row => ({...row,
                cells: row.cells.map((cell, i) => ({...cell, slot: slots.get(row.children[i]) ?? -1}))})),
            width, size, count: this.count, spacing: this.columnSpacing,
            range: Math.max(1, height - size), expansion: this.expansion, page: this.pagePos,
            margin: {top: container.margin_top, bottom: container.margin_bottom},
        });

        container.set_clip(0, frame.top, width, frame.bottom - frame.top);
        const rtl = container.text_direction === Clutter.TextDirection.RTL;
        const childBox = new Clutter.ActorBox();
        const snap = v => this._snap(container, v);
        rows.forEach((row, r) => row.children.forEach((child, c) => {
            const f = frame.rows[r][c];
            const x1 = snap(rtl ? width - f.x - f.width : f.x);
            const x2 = snap(rtl ? width - f.x : f.x + f.width);
            const y1 = snap(f.y);
            childBox.set_origin(box.x1 + x1, box.y1 + y1);
            childBox.set_size(x2 - x1, snap(f.y + f.height) - y1);
            child.opacity = Math.round(255 * f.opacity);
            const tile = this.morphs.get(child);
            tile?.setWidth(x2 - x1, row.cells[c].width);
            child.allocate(childBox);
            tile?.setReveal(f.reveal);
        }));
    }

    // the children as the shell has them
    release(container) {
        container.remove_clip();
        for (const child of container) {
            if (child !== this._placeholder)
                child.opacity = 255;
        }
    }
});

// changes the box its actor is given: `place(box)`
const PlaceConstraint = GObject.registerClass(class ShadePlaceConstraint extends Clutter.Constraint {
    constructor(place) {
        super();
        this._place = place;
    }

    vfunc_update_allocation(_actor, box) {
        this._place(box);
    }
});

// the title comes in while the tile grows from this part of the title's width to all of it, the arrow over this part of the
// way from the round button to the tile
const TEXT_FROM = 0.7;
const ARROW_IN = [0.5, 1];
// between a title and the tile's end or the arrow, at least (px)
const TEXT_END = 9;

// The inside of one tile while the tile is narrower than in the grid. Its content is laid out as wide as in the grid at every
// step, so the icon stands still in the tile, no text is shaped again and no title changes its ellipsis; the title and the
// arrow fade in once the tile has room for them. A tile with a menu is two buttons side by side, each with one round end: the
// first one gets the whole tile and both ends round, the arrow's lies over its end.
export class TileMorph {
    // @tile: a QuickToggle or a QuickMenuToggle; @onLongPress: a long press anywhere on it, while the shade is at rest;
    // @takesLongPress(): whether it is one now. If not, the touch stays a tap
    constructor(tile, {onLongPress, takesLongPress}) {
        this.tile = tile;
        this._reveal = 1;
        this._shaped = false;
        this._constraints = [];

        // what the shell builds: [QuickToggle: box: icon, titles] or [QuickMenuToggle: box: QuickToggle, separator, button]
        this._arrow = tile._menuButton ?? null;
        this._main = this._arrow ? tile._box?.get_first_child() : tile;
        this._separator = this._arrow?.get_previous_sibling() ?? null;
        this._content = this._main?.get_child() ?? null;
        this._icon = this._content?.get_first_child() ?? null;
        this._text = this._content?.get_last_child() ?? null;
        // another build of a tile keeps its inside and is only cut at its edge
        this.known = !!this._text && this._text !== this._icon;
        if (this.known) {
            this._place(this._content, box => this._alignStart(box, this._full - this._arrowSpace()));
            if (this._arrow) {
                this._place(this._main, box => this._alignStart(box, this._width));
                this._place(this._separator, box => this._alignEnd(box, this._arrowWidth(), this._separatorWidth()));
                this._place(this._arrow, box => this._alignEnd(box, 0, this._arrowWidth()));
            }
        }

        this._longPress = new Clutter.LongPressGesture({enabled: false});
        this._longPress.connect('may-recognize', () => takesLongPress());
        this._longPress.connect('recognize', () => onLongPress());
        tile.add_action(this._longPress);
    }

    _place(actor, place) {
        const constraint = new PlaceConstraint(box => {
            if (this._shaped)
                place(box);
        });
        actor.add_constraint(constraint);
        this._constraints.push([actor, constraint]);
    }

    get _rtl() {
        return this.tile.text_direction === Clutter.TextDirection.RTL;
    }

    _arrowWidth() {
        return this._arrow?.visible ? this._arrow.get_preferred_width(-1)[1] : 0;
    }

    _separatorWidth() {
        return this._arrow?.visible ? this._separator.get_preferred_width(-1)[1] : 0;
    }

    _arrowSpace() {
        return this._arrowWidth() + this._separatorWidth();
    }

    // BOX as wide as WIDTH, from the tile's leading edge
    _alignStart(box, width) {
        const x1 = this._rtl ? this._width - width : 0;
        box.x1 = x1;
        box.x2 = x1 + width;
    }

    // BOX as wide as WIDTH, SPACE from the tile's trailing edge
    _alignEnd(box, space, width) {
        const x1 = this._rtl ? space : this._width - space - width;
        box.x1 = x1;
        box.x2 = x1 + width;
    }

    // before the tile is allocated: it is now WIDTH wide, and FULL in the grid
    setWidth(width, full) {
        this._width = width;
        this._full = full;
    }

    // after the tile is allocated, REVEAL 0 (the round button) to 1 (the tile): what shows of the inside and where. Nothing
    // here asks for another layout.
    setReveal(reveal) {
        if (reveal === 1 && this._reveal === 1)
            return;
        this._reveal = reveal;
        if (!this.known) {
            this.tile.clip_to_allocation = reveal < 1;
            return;
        }
        const rtl = this._rtl;
        // where ACTOR starts in the content, from the leading edge
        const start = ({x1, x2}) => rtl ? this._content.width - x2 : x1;
        // the theme sets the icon at a padding, which is next to the round button's middle and not in it
        const icon = this._icon.get_allocation_box();
        const centred = (this.tile.height - icon.get_width()) / 2;
        this._icon.translation_x = (centred - start(icon)) * (1 - reveal) * (rtl ? -1 : 1);

        const arrowIn = ramp(reveal, ...ARROW_IN);
        for (const actor of this._arrow ? [this._separator, this._arrow] : []) {
            actor.opacity = Math.round(255 * arrowIn);
            // not there for a finger either
            if (arrowIn > 0)
                actor.remove_clip();
            else
                actor.set_clip(0, 0, 0, 0);
        }

        if (reveal === 1) {
            this._text.opacity = 255;
            this._text.remove_clip();
            return;
        }
        const text = this._text.get_allocation_box();
        const width = text.get_width();
        const room = Math.max(0, this._width - start(text) - this._arrowSpace() - TEXT_END);
        this._text.opacity = Math.round(255 * ramp(room / Math.max(1, width), TEXT_FROM, 1));
        this._text.set_clip(rtl ? width - room - TEXT_END : 0, 0, room + TEXT_END, text.get_height());
    }

    // SHAPED: the tile is a round button or on its way from one; REST: it can be pressed, as a button of the collapsed row or
    // as a tile of the expanded grid, and is not on its way between them. Changes the style, so it is for the steps between the
    // states and not for every frame.
    setState(shaped, rest) {
        this._longPress.enabled = rest;
        if (shaped === this._shaped)
            return;
        this._shaped = shaped;
        // the constraints give other boxes now, at the same width of the tile
        this._constraints.forEach(([actor]) => actor.queue_relayout());
        if (!this.known || !this._arrow)
            return;
        // both ends round, and as wide as the tile (the constraints above)
        this._main.style = shaped ? 'border-radius: 999px;' : null;
        this._arrow.can_focus = !shaped;
    }

    destroy() {
        this.setReveal(1);
        this.setState(false, false);
        this._constraints.splice(0).forEach(([actor, constraint]) => actor.remove_constraint(constraint));
        this.tile.remove_action(this._longPress);
    }
}
