// The quick settings' shade in two stages on the phone: collapsed (one row of icon buttons over the notifications) and
// expanded (the shell's grid), with the gestures between them (plan: docs/plans/shade-collapse.md, phase 2, #115).
//
// It is one layout that changes shape: `expansion`, 0 collapsed to 1 expanded, is all the state there is, and shadelayout.js
// places the shell's own tiles for it. The finger, the release and a tap on the handle all only change that number.
//
// Three states: closed, collapsed, expanded; one gesture moves one stage. The shade always opens collapsed: closing sets
// it back at once (on menu-closed, so the top bar's next pull measures the collapsed sheet). A pull down on the open
// shade expands it, a push up collapses it, the next push up closes it as the shell does. The handle under the tiles
// toggles by tap or Enter.
//
// A long press on a tile, collapsed or expanded, opens its page in Settings (tilesettings.js). A tile without one, and every
// tile on the lock screen, does what it did before: collapsed the shade expands and the tile's menu opens, expanded the
// touch is a tap.
//
// Everything here reaches into private fields of GNOME Shell Mobile's QuickSettingsMenu. A shape check at the start looks
// for each of them; if one is missing this part stays off, the log names the field, and the shade is the shell's own.
// Outside the XSMALL size class (a desktop, Debian's gnome-shell, which has no size classes) the part does nothing either.
//
// While on, it owns:
// - menu._grid's layout manager (ShadeLayout) and the inside of its tiles (TileMorph). The column spans are copied into its
//   own child meta and back, because a layout manager's meta does not survive a swap;
// - the four handlers of menu._panGesture: blocked, and the part's own connected; the closing calls the shell's;
// - the notification list's pan gesture: disabled while expanded, so a push up on the list collapses the tiles first;
// - an actor of its own in menu._innerBox: the handle.
// destroy() gives all of it back.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Layout from 'resource:///org/gnome/shell/ui/layout.js';
import {QuickMenuToggle, QuickToggle} from 'resource:///org/gnome/shell/ui/quickSettings.js';

import {ShadeEdit} from './shadeedit.js';
import {ShadeLayout, TileMorph} from './shadelayout.js';
import {pageAt} from './shademorph.js';
import {Spring} from './shademotion.js';
import {ShadePager, rowsPerPage} from './shadepages.js';
import {isTile} from './shadetiles.js';
import {tileSettings} from './tilesettings.js';

// a release faster than this (px/ms) goes on in its direction: the number the shell's closing uses
const FLICK = 0.9;
// the release and the tap: libadwaita's sheet stiffness, critically damped, so the sheet does not swing past its stage
export const SETTLE_SPRING = Object.freeze({damping: 1, stiffness: 400, mass: 1});
// and it is there once it is this near (px)
const SETTLED = 0.5;
const PAN_SIGNALS = ['recognize', 'pan-update', 'end', 'cancel'];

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

export class ShadeCollapse {
    // @menu: the quick settings' menu; @settings: shell@atoll's Gio.Settings (the tile keys, to follow the row); @gettext;
    // @systemShows(tile): whether the system shows a tile, whatever the keys say; @tick(): felt under the finger as a long press
    // opens Settings
    constructor({menu, settings, gettext, systemShows = tile => tile.visible, tick = () => {}}) {
        this._menu = menu;
        this._settings = settings;
        this._ = gettext;
        this._systemShows = systemShows;
        this._tick = tick;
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

    // the tiles of the collapsed row, in its order
    get rowTiles() {
        return this._active ? this._layout.rowTiles(this._menu._grid) : [];
    }

    get pager() {
        return this._pager ?? null;
    }

    get layout() {
        return this._layout ?? null;
    }

    // how many buttons the collapsed row holds
    get rowCount() {
        return this._layout?.count ?? 0;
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
        this._stopSettling = null;
        this._pan = null;
        this._tiles = new Map();   // child of the grid -> {morph, ids} of what this part hangs on it
        this._own = [];   // [object, id] of this takeover
        this._rebuildIdle = 0;
        this._focused = null;

        // the grid's layout, with the column spans copied over
        this._shellLayout = layout;
        const spans = new Map(grid.get_children().map(c => [c, layout.get_child_meta(grid, c).column_span]));
        this._layout = new ShadeLayout(placeholder, {
            nColumns: layout.nColumns, rowSpacing: layout.row_spacing, columnSpacing: layout.column_spacing,
            onRow: () => {
                this._syncStates();
                this._queueRebuild();
            },
        });
        grid.layout_manager = this._layout;
        for (const [child, span] of spans)
            this._layout.child_set_property(grid, child, 'column-span', span);
        // the layout cuts the grid itself
        this._gridClipped = grid.clip_to_allocation;
        grid.clip_to_allocation = false;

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
        this._layout.isTile = child => isTile(grid, child);
        this._layout.dotsRow = this._pager.row;
        grid.add_child(this._pager.row);
        this._layout.child_set_property(grid, this._pager.row, 'column-span', -1);

        this._own.push([grid, grid.connect('style-changed', () => this._queueRebuild())]);

        // the handle under the grid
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

        this._own.push([global.stage, global.stage.connect('notify::key-focus', () => this._onFocus())]);
        this._own.push([Main.layoutManager, Main.layoutManager.connect('monitors-changed', () => this._queueRebuild())]);

        // closing sets the shade back at once, before the next open lays it out
        this._own.push([menu, menu.connect('menu-closed', () => this._reset())]);
        this._own.push([menu, menu.connect('open-state-changed', (_m, open) => {
            if (open) {
                this._focused = null;
                this._rebuild();
            } else {
                this._reset();
            }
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
        for (const child of [...this._tiles.keys()])
            this._forgetTile(child);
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
        this._layout.release(grid);
        grid.clip_to_allocation = this._gridClipped;

        this._handle.destroy();
        this._handle = this._layout = null;
        this._active = false;
    }

    _setExpansion(expansion) {
        const before = this._expansion;
        this._expansion = expansion;
        this._layout.setExpansion(expansion);
        // the row is always the first page's: that one slides in while the shade collapses from another
        if (expansion === 0)
            this._pager.reset();
        else
            this._pager.showPos(pageAt(this._pager.pos, expansion));
        if (expansion < 1) {
            this._pager.setExpanded(false);
            // a tile's menu has its place in the expanded grid only: collapsing closes it (expanding to open one does not)
            if (expansion < before) {
                this._edit?.leave();
                this._menu._activeMenu?.close(false);
            }
        } else {
            this._pager.setExpanded(true);
        }
        // expanded, a push up on the list collapses the tiles instead of scrolling it
        this._listPan.enabled = expansion < 1;
        // the rest is by state, and a change of style costs more than a frame's layout
        if (this._isRest(before) || this._isRest(expansion))
            this._syncStates();
    }

    _isRest(expansion) {
        return expansion === 0 || expansion === 1;
    }

    // what the tiles and the handle are in the state the shade is in: collapsed, expanded or on the way
    _syncStates() {
        const expanded = this._expansion === 1;
        const row = this._expansion === 0 ? this.rowTiles : [];
        const shaped = expanded ? [] : this._layout.shapedTiles(this._menu._grid);
        for (const [child, {morph}] of this._tiles)
            morph?.setState(shaped.includes(child), expanded || row.includes(child));
        this._handle.accessible_name = expanded ? this._('Collapse Quick Settings') : this._('Expand Quick Settings');
    }

    _reset() {
        this._stopAnimation();
        this._pan = null;
        this._edit?.leave();
        this._pager?.reset();
        if (this._expansion !== 0)
            this._setExpansion(0);
    }

    // the difference between the expanded and the collapsed sheet, in px
    _range() {
        const grid = this._menu._grid;
        return this._layout.range(grid, grid.width);
    }

    // The keyboard's focus. Collapsed it goes along the row's buttons; past them the shade expands, and coming in from
    // outside it starts at the first button, not at the system row that stands before the tiles in the grid. Expanded, a tile
    // on another page brings its page into view.
    _onFocus() {
        const grid = this._menu._grid;
        const from = this._focused;
        const focus = global.stage.key_focus;
        this._focused = focus;
        if (!focus || !this._menu.isOpen || !grid.contains(focus))
            return;
        const row = this.rowTiles;
        if (this._expansion === 0) {
            if (row.some(tile => tile.contains(focus)))
                return;
            if (row.length && !row.some(tile => from && tile.contains(from))) {
                row[0].navigate_focus(null, St.DirectionType.TAB_FORWARD, false);
                return;
            }
        }
        if (this._expansion < 1)
            this.expand();
        const child = grid.get_children().find(c => c.contains(focus));
        if (child && child !== this._pager.row)
            this._pager.goTo(this._layout.pageOf(grid, child));
    }

    _stopAnimation() {
        this._stopSettling?.();
        this._stopSettling = null;
    }

    get _animated() {
        return St.Settings.get().enable_animations && this._menu.isOpen && this._menu.box.mapped;
    }

    // STEP(ms) on every frame for DURATION ms or until it returns true, then ONDONE. Returns what stops it half way. The time
    // runs from now: a timeline's own starts at its first frame, where the shade would stand still for a frame after a release.
    _run(duration, step, onDone) {
        const slow = St.Settings.get().slow_down_factor;
        const timeline = new Clutter.Timeline({
            actor: this._menu.box,
            duration: Math.max(1, Math.round(duration * slow)),
        });
        const start = GLib.get_monotonic_time();
        let running = true;
        const end = () => {
            if (!running)
                return;
            running = false;
            timeline.stop();
            if (this._active)
                onDone();
        };
        timeline.connect('new-frame', () => {
            if (running && step((GLib.get_monotonic_time() - start) / 1000 / slow))
                end();
        });
        timeline.connect('completed', end);
        timeline.start();
        return () => {
            running = false;
            timeline.stop();
        };
    }

    // APPLY(value) from FROM to TO over DISTANCE px (VELOCITY px/ms at the start, 0 for none), at once without
    // animations; then ONDONE. Returns what stops it half way.
    _tween(from, to, velocity, distance, apply, onDone) {
        const finish = () => {
            apply(to);
            onDone?.();
        };
        if (from === to || !this._animated) {
            finish();
            return () => {};
        }
        const duration = velocity ? Math.clamp(Math.abs(to - from) * distance / Math.abs(velocity), 100, 300) : 250;
        return this._run(duration, ms => {
            const t = Math.min(1, ms / duration);
            apply(from + (to - from) * t * (2 - t));
        }, finish);
    }

    // to TARGET (0 or 1), going on with the finger's VELOCITY (px/ms), at once without animations; then ONDONE
    animateTo(target, velocity = 0, onDone = null) {
        this._stopAnimation();
        const finish = () => {
            this._stopSettling = null;
            this._setExpansion(target);
            onDone?.();
        };
        if (this._expansion === target || !this._animated) {
            finish();
            return;
        }
        const range = this._range();
        const way = Math.sign(target - this._expansion);
        const spring = new Spring({from: this._expansion * range, to: target * range, velocity, ...SETTLE_SPRING});
        this._stopSettling = this._run(spring.duration, ms => {
            const value = spring.valueAt(ms);
            // a fast release would carry it past the stage: it stops there
            if ((target * range - value) * way <= SETTLED)
                return true;
            this._setExpansion(Math.clamp(value / range, 0, 1));
            return false;
        }, finish);
    }

    // whether the shade is moving to a stage by itself
    get settling() {
        return !!this._stopSettling;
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
        this._pan = {mode: this.editing ? 'none' : null, start: this._expansion, at: this._expansion};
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
            this._panTo(pan, Math.clamp(pan.at + dy / this._range(), 0, 1));
    }

    // the finger is at the expansion AT. Without animations nothing is shown half way: the stage changes as soon as the
    // finger has gone as far as a release would need
    _panTo(pan, at) {
        pan.at = at;
        const shown = St.Settings.get().enable_animations ? at : settleTarget(pan.mode, at, 0);
        if (shown !== this._expansion)
            this._setExpansion(shown);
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
        this.animateTo(settleTarget(pan.mode, pan.at, velocity), velocity);
    }

    _panCancel(gesture) {
        const pan = this._pan;
        this._pan = null;
        if (pan?.mode === 'close')
            this._menu._panCancel(gesture);
        else if (pan)
            this.animateTo(pan.start);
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

    // GONE: CHILD is being destroyed, there is nothing to give back
    _forgetTile(child, gone = false) {
        const tile = this._tiles.get(child);
        if (!tile)
            return;
        this._tiles.delete(child);
        this._layout.morphs.delete(child);
        tile.ids.forEach(([obj, id]) => obj.disconnect(id));
        if (!gone)
            tile.morph?.destroy();
    }

    // what this part hangs on a child of the grid
    _watchTile(child) {
        const ids = [[child, child.connect('destroy', () => this._forgetTile(child, true))]];
        // a tile the system shows or hides changes the row
        if (child instanceof QuickToggle || child instanceof QuickMenuToggle)
            ids.push([child, child.connect('notify::visible', () => this._queueRebuild())]);
        // a menu opening by itself, collapsed: the shade expands, where the menu has its place
        if (child.menu) {
            ids.push([child.menu, child.menu.connect('open-state-changed', (_m, open) => {
                if (open && this._expansion < 1)
                    this.expand();
            })]);
        }
        let morph = null;
        if (isTile(this._menu._grid, child)) {
            morph = new TileMorph(child, {
                onLongPress: () => this._onLongPress(child),
                takesLongPress: () => this._expansion === 0 || tileSettings(child) !== null,
            });
            this._layout.morphs.set(child, morph);
        }
        this._tiles.set(child, {morph, ids});
    }

    // on TILE: its page in Settings, or, as a button of the collapsed row, the expanded shade with the tile's menu
    _onLongPress(tile) {
        const openSettings = tileSettings(tile);
        if (openSettings) {
            this._tick();
            openSettings();
            return;
        }
        this.expand(() => {
            if (tile.menuEnabled !== false && tile.menu)
                tile.menu.open(true);
        });
    }

    _rebuild() {
        const grid = this._menu._grid;
        for (const child of grid.get_children()) {
            if (child !== this._shape.placeholder && child !== this._pager.row && !this._tiles.has(child))
                this._watchTile(child);
        }
        const monitor = Main.layoutManager.primaryMonitor;
        this._layout.rowsPerPage = rowsPerPage(monitor.width, monitor.height);
        this._layout.layout_changed();
        this._pager.setCount(this._layout.pageCount(grid));
        this._syncStates();
        this._edit?.refresh();
    }

    destroy() {
        for (const [obj, id] of this._ids.splice(0))
            obj.disconnect(id);
        if (this._active && this._menu.isOpen)
            this._menu.close({animate: false});
        this._giveBack();
    }
}
