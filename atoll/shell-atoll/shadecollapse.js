// The quick settings' shade in two stages on the phone: collapsed (one row of icon buttons over the notifications) and
// expanded (the shell's grid), with the gestures between them (plan: docs/plans/shade-collapse.md, phase 2, #115).
//
// Three states: closed, collapsed, expanded; one gesture moves one stage. The shade always opens collapsed: closing sets
// it back at once (on menu-closed, so the top bar's next pull measures the collapsed sheet). A pull down on the open
// shade expands it, a push up collapses it, the next push up closes it as the shell does. The handle under the tiles
// toggles by tap or Enter.
//
// Everything here reaches into private fields of GNOME Shell Mobile's QuickSettingsMenu. A shape check at the start looks
// for each of them; if one is missing this part stays off, the log names the field, and the shade is the shell's own.
// Outside the XSMALL size class (a desktop, Debian's gnome-shell, which has no size classes) the part does nothing either.
//
// While on, it owns:
// - menu._grid's layout manager (ShadeLayout): the shell's rows, with the height scaled by the expansion. The column
//   spans are copied into its own child meta and back, because a layout manager's meta does not survive a swap;
// - the four handlers of menu._panGesture: blocked, and the part's own connected; the closing calls the shell's;
// - the notification list's pan gesture: disabled while expanded, so a push up on the list collapses the tiles first;
// - two actors of its own in menu._innerBox: the collapsed row and the handle.
// destroy() gives all of it back.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Layout from 'resource:///org/gnome/shell/ui/layout.js';
import {QuickMenuToggle, QuickToggle} from 'resource:///org/gnome/shell/ui/quickSettings.js';

import {ShadeEdit} from './shadeedit.js';
import {ROWS_PORTRAIT, ShadePager, paginate, rowsPerPage} from './shadepages.js';
import {followIcon, isTile} from './shadetiles.js';

// the collapsed row holds this many buttons at least and at most
export const ROW_MIN = 4;
export const ROW_MAX = 8;
// the least space between two buttons of the row: the theme's $base_padding (gnome-shell-sass/_common.scss, 6px)
export const ROW_SPACING = 6;
// a release faster than this (px/ms) goes on in its direction: the number the shell's closing uses
const FLICK = 0.9;
const PAN_SIGNALS = ['recognize', 'pan-update', 'end', 'cancel'];

// How many buttons fit in a row WIDTH wide, each BUTTON square, with at least SPACING between them, clamped to 4 to 8.
export function rowCount(width, button, spacing = ROW_SPACING) {
    if (!(button > 0))
        return ROW_MIN;
    return Math.clamp(Math.floor((width + spacing) / (button + spacing)), ROW_MIN, ROW_MAX);
}

// Where a released pan settles (0 collapsed, 1 expanded): MODE 'expand' (from collapsed, down) or 'collapse' (from
// expanded, up), at EXPANSION, released at VELOCITY (px/ms, down positive). The thresholds are the shell's closing ones:
// a flick, or a quarter of the way with the finger not moving back. A pan never leaves the two stages it began between.
export function settleTarget(mode, expansion, velocity) {
    if (mode === 'expand')
        return velocity > FLICK || (expansion > 0.25 && velocity >= 0) ? 1 : 0;
    return velocity < -FLICK || (expansion < 0.75 && velocity <= 0) ? 0 : 1;
}

// The notification list's own pan gesture: no field holds it. On the list's scroll view it is the Clutter.PanGesture
// without a name that has a may-recognize handler ("StScrollView pan" is the scroll view's own, not to be touched).
function listPanGesture(scrollView) {
    const pans = scrollView.get_actions().filter(a => a instanceof Clutter.PanGesture &&
        a.name !== 'StScrollView pan' && GObject.signal_handler_find(a, {signalId: 'may-recognize'}) > 0);
    return pans.length === 1 ? pans[0] : null;
}

// The private parts of MENU the collapse needs: {missing: the first field not found, or null; ...the parts}.
export function shadeShape(menu) {
    const fail = missing => ({missing});
    if (!menu)
        return fail('menu');
    for (const field of ['box', '_grid', '_innerBox', '_boxPointer', '_messageList', '_panGesture']) {
        if (!menu[field])
            return fail(field);
    }
    for (const method of ['_panBegin', '_panUpdate', '_panEnd', '_panCancel']) {
        if (typeof menu[method] !== 'function')
            return fail(method);
    }
    if (menu._grid.get_parent() !== menu._innerBox)
        return fail('_grid in _innerBox');
    const layout = menu._grid.layout_manager;
    const placeholder = layout?._overlay;
    if (!(placeholder instanceof Clutter.Actor) || placeholder.get_parent() !== menu._grid)
        return fail('_grid.layout_manager._overlay');
    for (const prop of ['nColumns', 'row_spacing', 'column_spacing']) {
        if (typeof layout[prop] !== 'number')
            return fail(`_grid.layout_manager.${prop}`);
    }
    const anyChild = menu._grid.get_children().find(c => c !== placeholder);
    if (anyChild && typeof layout.get_child_meta(menu._grid, anyChild)?.column_span !== 'number')
        return fail('_grid.layout_manager column-span');
    const handlers = PAN_SIGNALS.map(s => GObject.signal_handler_find(menu._panGesture, {signalId: s}));
    if (handlers.some(id => !id))
        return fail('_panGesture handlers');
    const scrollView = menu._messageList._scrollView;
    if (!(scrollView instanceof St.ScrollView))
        return fail('_messageList._scrollView');
    const listPan = listPanGesture(scrollView);
    if (!listPan)
        return fail('_messageList._scrollView pan gesture');
    return {missing: null, layout, placeholder, handlers, scrollView, listPan};
}

const ShadeMeta = GObject.registerClass({
    Properties: {
        'column-span': GObject.ParamSpec.int('column-span', null, null, GObject.ParamFlags.READWRITE,
            -1, GLib.MAXINT32, 1),
    },
}, class ShadeMeta extends Clutter.LayoutMeta {});

// The grid's layout while the part is on: rows of N columns filled in child order, a child of span -1 the whole row; the
// overlay placeholder (the room an open tile menu takes) goes under the row of the open menu. The height is the full
// grid's times `expansion`; the children are placed as in the full grid, so the grid's clip shows them from the top.
// The spacing and the columns come from the grid's style, as the shell's layout reads them.
const ShadeLayout = GObject.registerClass(class ShadeLayout extends Clutter.LayoutManager {
    constructor(placeholder, {nColumns, rowSpacing, columnSpacing}) {
        super();
        this._placeholder = placeholder;
        this.nColumns = nColumns;
        this.rowSpacing = rowSpacing;
        this.columnSpacing = columnSpacing;
        this.expansion = 1;
        this.pagePos = 0;
        this.rowsPerPage = ROWS_PORTRAIT;
        // set by the part: whether a child may stand on a page; the row of the page dots
        this.isPaged = null;
        this.dotsRow = null;
        this._container = null;
        this._styleId = 0;
    }

    vfunc_get_child_meta_type() {
        return ShadeMeta.$gtype;
    }

    vfunc_set_container(container) {
        if (this._container && this._styleId)
            this._container.disconnect(this._styleId);
        this._styleId = 0;
        this._container = container;
        if (container)
            this._styleId = container.connect('style-changed', () => this._readStyle());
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
        this.layout_changed();
    }

    setPagePos(pos) {
        if (this.pagePos === pos)
            return;
        this.pagePos = pos;
        this.layout_changed();
    }

    span(container, child) {
        const span = this.get_child_meta(container, child).column_span;
        return span === -1 ? this.nColumns : Math.clamp(span, 1, this.nColumns);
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
        const paged = rows.filter(row => this.isPaged && row.every(c => this.isPaged(c)));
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

    _opensMenu(row) {
        return row.some(c => c.menu?.actor.visible);
    }

    // one block's height, for a width, the overlay's room under an open menu's row counted
    _blockHeight(block, overlay) {
        const rowsHeight = rows => rows.reduce((h, r) => h + this._rowHeight(r) + (this._opensMenu(r) ? overlay : 0), 0) +
            Math.max(0, rows.length - 1) * this.rowSpacing;
        if (block.pages)
            return Math.max(...block.pages.map(rowsHeight));
        if (block.dots)
            return block.dots.get_preferred_height(-1)[1];
        return rowsHeight([block.row]);
    }

    // the grid's height expanded
    fullHeight(container, forWidth) {
        const {blocks} = this.plan(container);
        const [, overlay] = this._placeholder.get_preferred_height(forWidth);
        return blocks.reduce((h, b) => h + this._blockHeight(b, overlay), 0) +
            Math.max(0, blocks.length - 1) * this.rowSpacing;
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
        const height = Math.round(this.fullHeight(container, forWidth) * this.expansion);
        return [height, height];
    }

    vfunc_allocate(container, box) {
        const width = box.get_width();
        const [, overlay] = this._placeholder.get_preferred_height(width);
        this._placeholder.allocate_available_size(0, 0, width, overlay);
        const column = Math.floor((width - (this.nColumns - 1) * this.columnSpacing) / this.nColumns);
        const rtl = container.text_direction === Clutter.TextDirection.RTL;
        const childBox = new Clutter.ActorBox();
        // the rows of one page, at Y, shifted sideways by SHIFT; their height
        const place = (rows, y, shift) => {
            let top = y;
            for (const row of rows) {
                const height = this._rowHeight(row);
                let index = 0;
                for (const child of row) {
                    const span = this.span(container, child);
                    const w = column * span + this.columnSpacing * (span - 1);
                    const offset = index * (column + this.columnSpacing) + shift;
                    childBox.set_origin(rtl ? box.x2 - offset - w : box.x1 + offset, top);
                    childBox.set_size(w, height);
                    child.allocate(childBox);
                    index += span;
                }
                top += height + this.rowSpacing;
                if (this._opensMenu(row))
                    top += overlay;
            }
        };
        let y = box.y1;
        for (const block of this.plan(container).blocks) {
            if (block.pages) {
                block.pages.forEach((page, i) => place(page, y, Math.round((i - this.pagePos) * width)));
            } else if (block.dots) {
                childBox.set_origin(box.x1, y);
                childBox.set_size(width, block.dots.get_preferred_height(width)[1]);
                block.dots.allocate(childBox);
            } else {
                place([block.row], y, 0);
            }
            y += this._blockHeight(block, overlay) + this.rowSpacing;
        }
    }
});

// The collapsed row: COUNT places across the width, the first button at its start and the last at its end; its height the
// buttons' and the grid's margin above its first row, times (1 - expansion). Under the row are the grid's own margins
// (the grid is shown, 0 px high).
// COUNT follows the allocation: the buttons that fit the width; ONRECOUNT is called when it changes.
const RowLayout = GObject.registerClass(class RowLayout extends Clutter.LayoutManager {
    constructor(grid, onRecount) {
        super();
        this._grid = grid;
        this.expansion = 0;
        this.count = ROW_MIN;
        this._onRecount = onRecount;
    }

    setExpansion(expansion) {
        if (this.expansion === expansion)
            return;
        this.expansion = expansion;
        this.layout_changed();
    }

    buttonSize(container) {
        const first = container.get_first_child();
        return first ? first.get_preferred_height(-1)[1] : 0;
    }

    vfunc_get_preferred_width(_container, _forHeight) {
        return [0, 0];
    }

    vfunc_get_preferred_height(container, _forWidth) {
        const height = Math.round((this._grid.margin_top + this.buttonSize(container)) * (1 - this.expansion));
        return [height, height];
    }

    vfunc_allocate(container, box) {
        const size = this.buttonSize(container);
        const count = size > 0 ? rowCount(box.get_width(), size) : this.count;
        if (count !== this.count) {
            this.count = count;
            this._onRecount();
        }
        const step = (box.get_width() - size) / Math.max(1, this.count - 1);
        const rtl = container.text_direction === Clutter.TextDirection.RTL;
        const top = box.y1 + Math.round(this._grid.margin_top * (1 - this.expansion));
        const childBox = new Clutter.ActorBox();
        container.get_children().forEach((child, i) => {
            const x = Math.round(step * i);
            childBox.set_origin(rtl ? box.x2 - x - size : box.x1 + x, top);
            childBox.set_size(size, size);
            child.allocate(childBox);
        });
    }
});

export class ShadeCollapse {
    // @menu: the quick settings' menu; @settings: shell@atoll's Gio.Settings (the tile keys, to follow the row); @gettext;
    // @systemShows(tile): whether the system shows a tile, whatever the keys say
    constructor({menu, settings, gettext, systemShows = tile => tile.visible}) {
        this._menu = menu;
        this._settings = settings;
        this._ = gettext;
        this._systemShows = systemShows;
        this._shape = null;
        this._active = false;
        this._ids = [];
        this.missing = null;
        if (Layout.SizeClass?.XSMALL === undefined) {
            console.log('Atoll: shadecollapse: no size classes (not GNOME Shell Mobile): the shade stays the shell\'s');
            return;
        }
        this._shape = shadeShape(menu);
        this.missing = this._shape.missing;
        if (this.missing) {
            console.log(`Atoll: shadecollapse: the quick settings have no ${this.missing}: the shade stays the shell's`);
            return;
        }
        this._ids.push([Main.layoutManager, Main.layoutManager.connect('notify::size-class', () => this._follow())]);
        this._follow();
    }

    get active() {
        return this._active;
    }

    get expansion() {
        return this._active ? this._expansion : null;
    }

    // 'closed', 'collapsed', 'expanded', or 'moving' between the two
    get state() {
        if (!this._active || !this._menu.isOpen)
            return 'closed';
        if (this._expansion === 0)
            return 'collapsed';
        return this._expansion === 1 ? 'expanded' : 'moving';
    }

    // the tiles the collapsed row stands in for, in its order
    get rowTiles() {
        return this._standIns?.map(s => s.tile) ?? [];
    }

    get row() {
        return this._row ?? null;
    }

    get pager() {
        return this._pager ?? null;
    }

    get layout() {
        return this._layout ?? null;
    }

    // how many buttons the collapsed row holds
    get rowCount() {
        return this._rowLayout?.count ?? 0;
    }

    get editing() {
        return this._edit?.active ?? false;
    }

    // the edit mode: the shade expanded first
    edit() {
        if (!this._active)
            return;
        if (this._expansion < 1)
            this.expand(() => this._edit.enter());
        else
            this._edit.enter();
    }

    // the mode was left
    editLeft() {}

    get handle() {
        return this._handle ?? null;
    }

    // on in the XSMALL size class, off in the others; a change with the shade open closes it first
    _follow() {
        const phone = Main.layoutManager.size_class === Layout.SizeClass.XSMALL;
        if (phone === this._active)
            return;
        if (this._menu.isOpen)
            this._menu.close({animate: false});
        if (phone)
            this._takeOver();
        else
            this._giveBack();
    }

    _takeOver() {
        const menu = this._menu;
        const {layout, placeholder, handlers, listPan} = this._shape;
        const grid = menu._grid;
        this._active = true;
        this._expansion = 0;
        this._timeline = null;
        this._pan = null;
        this._standIns = [];
        this._tileMenus = new Map();
        this._own = [];   // [object, id] of this takeover
        this._rebuildIdle = 0;
        this._visibleWatched = new Map();

        // the grid's layout, with the column spans copied over
        this._shellLayout = layout;
        const spans = new Map(grid.get_children().map(c => [c, layout.get_child_meta(grid, c).column_span]));
        this._layout = new ShadeLayout(placeholder, {
            nColumns: layout.nColumns, rowSpacing: layout.row_spacing, columnSpacing: layout.column_spacing,
        });
        grid.layout_manager = this._layout;
        for (const [child, span] of spans)
            this._layout.child_set_property(grid, child, 'column-span', span);
        this._gridWas = {clip: grid.clip_to_allocation, opacity: grid.opacity};
        grid.clip_to_allocation = true;

        // the tiles in pages: the dots' row is a child of the grid, the layout puts it under the tiles
        this._pager = new ShadePager({
            grid,
            onPos: pos => this._layout.setPagePos(pos),
            animate: (from, to, velocity, apply, done) => this._tween(from, to, velocity, grid.width, apply, done),
            onEdit: () => this.edit(),
            gettext: this._,
        });
        this._edit = new ShadeEdit({collapse: this, menu, settings: this._settings, gettext: this._,
            systemShows: this._systemShows});
        this._layout.isPaged = child => isTile(grid, child);
        this._layout.dotsRow = this._pager.row;
        grid.add_child(this._pager.row);
        this._layout.child_set_property(grid, this._pager.row, 'column-span', -1);

        // the collapsed row above the grid, the handle under it
        this._rowLayout = new RowLayout(grid, () => this._queueRebuild());
        // the margins at the sides are the theme's for the grid, by its class: copied from the grid they were 0 on the 6T
        // (no style yet at the takeover, and no signal says that a margin changed)
        this._row = new St.Widget({layout_manager: this._rowLayout, x_expand: true, reactive: false,
            style_class: 'quick-settings-grid', style: 'margin-top: 0; margin-bottom: 0;'});
        menu._innerBox.insert_child_below(this._row, grid);
        this._own.push([grid, grid.connect('style-changed', () => this._queueRebuild())]);
        this._handle = new St.Button({
            can_focus: true,
            reactive: true,
            x_align: Clutter.ActorAlign.CENTER,
            style: 'padding: 8px 24px;',
            child: new St.Widget({
                style: 'width: 32px; height: 4px; border-radius: 2px; background-color: rgba(127, 127, 127, 0.5);',
            }),
        });
        this._handle.connect('clicked', () => this.toggle());
        menu._innerBox.insert_child_above(this._handle, grid);

        // the sheet's pan gesture: the shell's handlers blocked, this part's on
        const pan = menu._panGesture;
        this._panHandlers = handlers;
        handlers.forEach(id => GObject.signal_handler_block(pan, id));
        this._own.push(
            [pan, pan.connect('recognize', () => this._panBegin())],
            [pan, pan.connect('pan-update', g => this._panUpdate(g))],
            [pan, pan.connect('end', g => this._panEnd(g))],
            [pan, pan.connect('cancel', g => this._panCancel(g))]);
        this._listPan = listPan;

        // collapsed, the grid is 0 px high but shown (hidden, the shell's overlay for the tiles' menus, bound to the grid's
        // place, is laid out at NaN); keyboard focus moving into it expands the shade
        this._own.push([global.stage, global.stage.connect('notify::key-focus', () => {
            const focus = global.stage.key_focus;
            if (!focus || !this._menu.isOpen || !grid.contains(focus))
                return;
            if (this._expansion < 1)
                this.expand();
            // a tile on another page: that page comes into view
            let child = focus;
            while (child && child.get_parent() !== grid)
                child = child.get_parent();
            if (child && child !== this._pager.row)
                this._pager.goTo(this._layout.pageOf(grid, child));
        })]);
        this._own.push([Main.layoutManager, Main.layoutManager.connect('monitors-changed', () => this._queueRebuild())]);

        // closing sets the shade back at once, before the next open lays it out
        this._own.push([menu, menu.connect('menu-closed', () => this._reset())]);
        this._own.push([menu, menu.connect('open-state-changed', (_m, open) => {
            if (open)
                this._rebuild();
            else
                this._reset();
        })]);
        this._own.push([grid, grid.connect('child-added', () => this._queueRebuild())]);
        this._own.push([grid, grid.connect('child-removed', (_g, child) => {
            this._forgetTile(child);
            this._queueRebuild();
        })]);
        for (const key of ['quick-settings-tile-order', 'quick-settings-hidden-tiles'])
            this._own.push([this._settings, this._settings.connect(`changed::${key}`, () => this._queueRebuild())]);

        this._rebuild();
        this._setExpansion(0);
    }

    _giveBack() {
        if (!this._active)
            return;
        const menu = this._menu;
        const grid = menu._grid;
        this._stopAnimation();
        if (this._rebuildIdle)
            GLib.source_remove(this._rebuildIdle);
        this._rebuildIdle = 0;
        for (const [obj, id] of this._own.splice(0))
            obj.disconnect(id);
        for (const [, ids] of this._tileMenus)
            ids.forEach(([obj, id]) => obj.disconnect(id));
        this._tileMenus.clear();
        for (const [child, id] of this._visibleWatched)
            child.disconnect(id);
        this._visibleWatched.clear();
        this._clearStandIns();
        this._edit.destroy();
        this._edit = null;
        this._pager.destroy();
        this._pager = null;

        const pan = menu._panGesture;
        this._panHandlers.forEach(id => GObject.signal_handler_unblock(pan, id));
        this._listPan.enabled = true;

        // the spans from this part's meta: an item added meanwhile wrote its span there
        const spans = new Map(grid.get_children().map(c => [c, this._layout.get_child_meta(grid, c).column_span]));
        grid.layout_manager = this._shellLayout;
        for (const [child, span] of spans)
            this._shellLayout.child_set_property(grid, child, 'column-span', span);
        grid.clip_to_allocation = this._gridWas.clip;
        grid.opacity = this._gridWas.opacity;

        this._row.destroy();
        this._handle.destroy();
        this._row = this._handle = this._layout = this._rowLayout = null;
        this._active = false;
    }

    _setExpansion(expansion) {
        const collapsing = expansion < this._expansion;
        this._expansion = expansion;
        const grid = this._menu._grid;
        this._layout.setExpansion(expansion);
        this._rowLayout.setExpansion(expansion);
        grid.opacity = Math.round(255 * expansion);
        this._row.visible = expansion < 1;
        this._row.opacity = Math.round(255 * (1 - expansion));
        // expanded, a push up on the list collapses the tiles instead of scrolling it
        this._listPan.enabled = expansion < 1;
        this._handle.accessible_name = expansion === 1
            ? this._('Collapse Quick Settings') : this._('Expand Quick Settings');
        // a tile's menu has its place in the expanded grid only: collapsing closes it (expanding to open one does not)
        if (collapsing) {
            this._edit?.leave();
            this._menu._activeMenu?.close(false);
        }
    }

    _reset() {
        this._stopAnimation();
        this._pan = null;
        this._standIns?.forEach(s => (s.longPressed = false));
        this._edit?.leave();
        this._pager?.reset();
        if (this._expansion !== 0)
            this._setExpansion(0);
    }

    // the difference between the expanded and the collapsed sheet, in px
    _range() {
        const grid = this._menu._grid;
        const width = this._menu._innerBox.width || grid.width;
        return Math.max(1, this._layout.fullHeight(grid, width) - this._rowLayout.buttonSize(this._row) - grid.margin_top);
    }

    _stopAnimation() {
        if (!this._timeline)
            return;
        const timeline = this._timeline;
        this._timeline = null;
        timeline.stop();
    }

    // APPLY(value) from FROM to TO over DISTANCE px (VELOCITY px/ms at the start, 0 for none), at once without
    // animations; then ONDONE. Returns what stops it half way.
    _tween(from, to, velocity, distance, apply, onDone) {
        const settings = St.Settings.get();
        if (from === to || !settings.enable_animations || !this._menu.isOpen || !this._menu.box.mapped) {
            apply(to);
            onDone?.();
            return () => {};
        }
        const duration = (velocity ? Math.clamp(Math.abs(to - from) * distance / Math.abs(velocity), 100, 300) : 250) *
            settings.slow_down_factor;
        const timeline = new Clutter.Timeline({
            actor: this._menu.box,
            duration: Math.max(1, Math.round(duration)),
            progress_mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
        let running = true;
        timeline.connect('new-frame', () => apply(from + (to - from) * timeline.get_progress()));
        timeline.connect('stopped', (_t, finished) => {
            running = false;
            if (!finished || !this._active)
                return;
            apply(to);
            onDone?.();
        });
        timeline.start();
        return () => {
            if (running)
                timeline.stop();
        };
    }

    // to TARGET (0 or 1), at once without animations; then ONDONE
    animateTo(target, velocity = 0, onDone = null) {
        this._stopAnimation();
        const from = this._expansion;
        const settings = St.Settings.get();
        if (from === target || !settings.enable_animations || !this._menu.isOpen || !this._menu.box.mapped) {
            this._setExpansion(target);
            onDone?.();
            return;
        }
        const distance = Math.abs(target - from) * this._range();
        const duration = (velocity ? Math.clamp(distance / Math.abs(velocity), 100, 300) : 250) *
            settings.slow_down_factor;
        const timeline = new Clutter.Timeline({
            actor: this._menu.box,
            duration: Math.max(1, Math.round(duration)),
            progress_mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
        timeline.connect('new-frame', () => this._setExpansion(from + (target - from) * timeline.get_progress()));
        timeline.connect('stopped', (_t, finished) => {
            if (this._timeline === timeline)
                this._timeline = null;
            if (!finished || !this._active)
                return;
            this._setExpansion(target);
            onDone?.();
        });
        this._timeline = timeline;
        timeline.start();
    }

    expand(onDone = null) {
        this.animateTo(1, 0, onDone);
    }

    collapse() {
        this.animateTo(0);
    }

    toggle() {
        if (this._expansion < 1)
            this.expand();
        else
            this.collapse();
    }

    // the sheet's pan: the direction is taken from the first movement
    _panBegin() {
        this._stopAnimation();
        this._pan = {mode: this.editing ? 'none' : null, start: this._expansion, range: this._range()};
    }

    _panUpdate(gesture) {
        const pan = this._pan;
        if (!pan)
            return;
        const dy = gesture.get_delta().get_y();
        if (!pan.mode) {
            if (dy === 0)
                return;
            if (dy > 0)
                pan.mode = pan.start < 1 ? 'expand' : 'none';
            else
                pan.mode = pan.start > 0 ? 'collapse' : 'close';
            if (pan.mode === 'close')
                this._menu._panBegin(gesture);
        }
        if (pan.mode === 'close')
            this._menu._panUpdate(gesture);
        else if (pan.mode !== 'none')
            this._setExpansion(Math.clamp(this._expansion + dy / pan.range, 0, 1));
    }

    _panEnd(gesture) {
        const pan = this._pan;
        this._pan = null;
        if (!pan || !pan.mode || pan.mode === 'none')
            return;
        if (pan.mode === 'close') {
            this._menu._panEnd(gesture);
            return;
        }
        const velocity = gesture.get_velocity().get_y();
        this.animateTo(settleTarget(pan.mode, this._expansion, velocity), velocity);
    }

    _panCancel(gesture) {
        const pan = this._pan;
        this._pan = null;
        if (pan?.mode === 'close')
            this._menu._panCancel(gesture);
        else if (pan)
            this.animateTo(pan.start);
    }

    // a toggle of one column, shown: what the row may stand in for
    _isTile(child) {
        return child.visible && isTile(this._menu._grid, child);
    }

    _queueRebuild() {
        if (this._rebuildIdle)
            return;
        // after the shell set a new item's column span, and after shadetiles put it in its place
        this._rebuildIdle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._rebuildIdle = 0;
            if (this._active)
                this._rebuild();
            return GLib.SOURCE_REMOVE;
        });
    }

    _clearStandIns() {
        for (const standIn of this._standIns.splice(0)) {
            standIn.bindings.forEach(b => b.unbind());
            standIn.button.destroy();
        }
    }

    _forgetTile(child) {
        if (this._visibleWatched.has(child)) {
            child.disconnect(this._visibleWatched.get(child));
            this._visibleWatched.delete(child);
        }
        const ids = this._tileMenus.get(child);
        ids?.forEach(([obj, id]) => obj.disconnect(id));
        this._tileMenus.delete(child);
    }

    // a tile's menu opening by itself, collapsed: the shade expands at once, where the menu has its place
    _watchMenus() {
        for (const child of this._menu._grid.get_children()) {
            if (!child.menu || this._tileMenus.has(child))
                continue;
            this._tileMenus.set(child, [
                [child.menu, child.menu.connect('open-state-changed', (_m, open) => {
                    if (open && this._expansion < 1)
                        this.animateTo(1, 0);
                })],
                [child, child.connect('destroy', () => this._forgetTile(child))],
            ]);
        }
    }

    _rebuild() {
        this._watchMenus();
        this._clearStandIns();
        const grid = this._menu._grid;
        const monitor = Main.layoutManager.primaryMonitor;
        this._layout.rowsPerPage = rowsPerPage(monitor.width, monitor.height);
        this._layout.layout_changed();
        this._pager.setCount(this._layout.pageCount(grid));
        const tiles = grid.get_children().filter(c => this._isTile(c));
        // as many as fit the row's width: RowLayout counts them on allocation
        for (const tile of tiles.slice(0, this._rowLayout.count))
            this._standIns.push(this._makeStandIn(tile));
        // a tile the system shows or hides changes the row
        for (const child of grid.get_children()) {
            if ((child instanceof QuickToggle || child instanceof QuickMenuToggle) && !this._visibleWatched.has(child))
                this._visibleWatched.set(child, child.connect('notify::visible', () => this._queueRebuild()));
        }
        this._rowLayout.layout_changed();
        this._edit?.refresh();
    }

    // a round icon button bound to TILE's icon, checked state and sensitivity; a tap does what a tap on the tile does,
    // a long press expands the shade and opens the tile's menu there; in the row.
    _makeStandIn(tile) {
        const icon = new St.Icon({style_class: 'quick-toggle-icon', x_expand: true, y_expand: true,
            x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER});
        const button = new St.Button({
            style_class: 'quick-toggle button',
            style: 'min-width: 0; padding: 0;',
            can_focus: true,
            child: icon,
        });
        followIcon(tile, icon);
        const bindings = [
            tile.bind_property('checked', button, 'checked', GObject.BindingFlags.SYNC_CREATE),
            tile.bind_property('reactive', button, 'reactive', GObject.BindingFlags.SYNC_CREATE),
            tile.bind_property('title', button, 'accessible-name', GObject.BindingFlags.SYNC_CREATE),
        ];
        const standIn = {tile, button, bindings, longPressed: false};
        button.connect('clicked', () => {
            // a long press that StButton still took for a click
            if (standIn.longPressed) {
                standIn.longPressed = false;
                return;
            }
            // what StButton does on a click of the tile: a toggle button flips, then "clicked"
            if (tile.toggle_mode)
                tile.checked = !tile.checked;
            tile.emit('clicked', Clutter.BUTTON_PRIMARY);
        });
        const longPress = new Clutter.LongPressGesture();
        longPress.connect('recognize', () => {
            standIn.longPressed = true;
            this.expand(() => {
                if (tile.menuEnabled !== false && tile.menu)
                    tile.menu.open(true);
            });
        });
        button.add_action(longPress);
        this._row.add_child(button);
        return standIn;
    }

    destroy() {
        for (const [obj, id] of this._ids.splice(0))
            obj.disconnect(id);
        if (this._active && this._menu.isOpen)
            this._menu.close({animate: false});
        this._giveBack();
    }
}
