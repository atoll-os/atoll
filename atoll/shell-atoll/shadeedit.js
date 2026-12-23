// The edit mode of the quick settings' shade (plan: docs/plans/shade-collapse.md, decision 5, #115, phase 4a): the sheet
// shows two areas of stand-ins, the shown tiles and the hidden ones, and a tile is picked up and put down by tap, tap or by
// the keyboard; every drop writes the two keys that shadetiles.js reads (the order and the hidden ids). No drag yet (4b).
//
// EditModel is the list logic, pure: the keys in, the two lists, a pick-up with its undo, the keys out. ShadeEdit is the
// view: it hides the shade's own actors while it is on and gives them back, and writes to Gio.Settings on a drop only.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ensureActorVisibleInScrollView} from 'resource:///org/gnome/shell/misc/animationUtils.js';

import {touchButton} from './shadebutton.js';
import {HIDDEN_KEY, ORDER_KEY, followIcon, isTile, resolveOrder, tileIdOf} from './shadetiles.js';
import {
    CROSSFADE_TIME, DROP_SPRING, EDGE_SPEED, HOLD_SLOP, LIFT_HOLD, LIFT_SCALE, LIFT_TIME, SLIDE_TIME, SNAP_BACK_TIME,
    Spring, edgeScroll,
} from './shademotion.js';

// A pure function of the keys: EXISTING the ids of the tiles there are (the shell's order), ORDER and HIDDEN the keys'
// values. `shown` and `hidden` are the two lists; ids in the keys that name no tile are kept for the keys written.
export class EditModel {
    constructor(existing, order, hidden) {
        this._order = [...order];
        this._hiddenKey = [...hidden];
        const have = new Set(existing);
        const {all} = resolveOrder([...have], order, hidden);
        this.shown = all.filter(id => !hidden.includes(id));
        this.hidden = all.filter(id => hidden.includes(id));
        this._snapshot = null;
    }

    get lifted() {
        return this._snapshot?.id ?? null;
    }

    // [area, index] of ID, or null: area 'shown' or 'hidden'
    where(id) {
        for (const area of ['shown', 'hidden']) {
            const index = this[area].indexOf(id);
            if (index >= 0)
                return [area, index];
        }
        return null;
    }

    // picks ID up, to be put down by place() and drop(), or back by cancel()
    lift(id) {
        if (this._snapshot || !this.where(id))
            return false;
        this._snapshot = {id, shown: [...this.shown], hidden: [...this.hidden]};
        return true;
    }

    // the lifted tile to AREA at INDEX (counted without it, clamped)
    place(area, index) {
        const id = this.lifted;
        if (!id)
            return false;
        this.shown = this.shown.filter(i => i !== id);
        this.hidden = this.hidden.filter(i => i !== id);
        const list = this[area];
        list.splice(Math.max(0, Math.min(list.length, index)), 0, id);
        return true;
    }

    // puts the lifted tile down where it is: the keys to write, or null if it is where it was lifted from
    drop() {
        const snapshot = this._snapshot;
        this._snapshot = null;
        if (!snapshot)
            return null;
        const same = snapshot.shown.join() === this.shown.join() && snapshot.hidden.join() === this.hidden.join();
        return same ? null : this.keys();
    }

    cancel() {
        if (!this._snapshot)
            return;
        ({shown: this.shown, hidden: this.hidden} = this._snapshot);
        this._snapshot = null;
    }

    // The keys for the lists as they are: the order is the shown ids, then the hidden ones; an id of the old order that
    // names no tile stays after the id that preceded it (or first), and so do the hidden key's.
    keys() {
        const known = new Set([...this.shown, ...this.hidden]);
        const order = [...this.shown, ...this.hidden];
        this._order.forEach((id, i) => {
            if (known.has(id) || order.includes(id))
                return;
            let at = 0;
            for (let j = i - 1; j >= 0; j--) {
                const found = order.indexOf(this._order[j]);
                if (found >= 0) {
                    at = found + 1;
                    break;
                }
            }
            order.splice(at, 0, id);
        });
        const hidden = [...this.hidden, ...this._hiddenKey.filter(id => !known.has(id))];
        return {order, hidden};
    }
}

// Places its children by their order in `columns` columns of `tileHeight`, `spacing` apart, at least `minRows` rows high;
// `background` (a child of its own, behind them) fills the box. The slots are by index, so the 4b drag can move a gap.
const SlotLayout = GObject.registerClass(class SlotLayout extends Clutter.LayoutManager {
    constructor({columns, spacing, tileHeight, minRows = 0}) {
        super();
        this.columns = columns;
        this.spacing = spacing;
        this.tileHeight = tileHeight;
        this.minRows = minRows;
        this.background = null;
    }

    _tiles(container) {
        return container.get_children().filter(c => c !== this.background && c.visible);
    }

    rows(container) {
        return Math.max(this.minRows, Math.ceil(this._tiles(container).length / this.columns));
    }

    vfunc_get_preferred_width(_container, _forHeight) {
        return [0, 0];
    }

    vfunc_get_preferred_height(container, _forWidth) {
        const rows = this.rows(container);
        const h = rows * this.tileHeight + Math.max(0, rows - 1) * this.spacing;
        return [h, h];
    }

    // the box of slot INDEX in a box of WIDTH
    slotBox(index, width) {
        const w = Math.floor((width - (this.columns - 1) * this.spacing) / this.columns);
        const col = index % this.columns;
        const row = Math.floor(index / this.columns);
        return [col * (w + this.spacing), row * (this.tileHeight + this.spacing), w, this.tileHeight];
    }

    vfunc_allocate(container, box) {
        const width = box.get_width();
        const rtl = container.text_direction === Clutter.TextDirection.RTL;
        const childBox = new Clutter.ActorBox();
        if (this.background) {
            childBox.set_origin(box.x1, box.y1);
            childBox.set_size(width, box.get_height());
            this.background.allocate(childBox);
        }
        this._tiles(container).forEach((child, i) => {
            const [x, y, w, h] = this.slotBox(i, width);
            childBox.set_origin(rtl ? box.x2 - x - w : box.x1 + x, box.y1 + y);
            childBox.set_size(w, h);
            child.allocate(childBox);
        });
    }
});

const extentsOf = actor => {
    const e = actor.get_transformed_extents();
    return {x: e.get_x(), y: e.get_y(), w: e.get_width(), h: e.get_height()};
};
const fmt = (text, ...args) => text.replace(/%[sd]/g, () => String(args.shift()));
// the space between the shade's rows, as the grid's
const SPACING = 12;
const isAnimated = () => St.Settings.get().enable_animations;

export class ShadeEdit {
    // @collapse: the ShadeCollapse the mode belongs to; @menu, @settings (shell@atoll's), @gettext, @systemShows as there
    constructor({collapse, menu, settings, gettext, systemShows}) {
        this._collapse = collapse;
        this._menu = menu;
        this._settings = settings;
        this._ = gettext;
        this._systemShows = systemShows;
        this._editor = null;
        this._ids = [];
        this._rebuildIdle = 0;
        this._drag = null;
        this._edgeTimer = 0;
        this._dragEnded = 0;
    }

    get active() {
        return this._editor !== null;
    }

    get model() {
        return this._model ?? null;
    }

    get editor() {
        return this._editor;
    }

    // the tile widgets of the areas, in order
    get shownTiles() {
        return this._areas?.shown.get_children().filter(c => c !== this._layouts.shown.background) ?? [];
    }

    get hiddenTiles() {
        return this._areas?.hidden.get_children().filter(c => c !== this._layouts.hidden.background) ?? [];
    }

    // the real tiles of the shade by id, in the shell's order: the ones the system shows. One it does not (a wired
    // network's without a cable, a VPN's without a VPN) is not there to be moved, and may not even have a title
    _tilesById() {
        const grid = this._menu._grid;
        const byId = new Map();
        for (const tile of grid.get_children()) {
            if (isTile(grid, tile) && this._systemShows(tile) && !byId.has(tileIdOf(tile)))
                byId.set(tileIdOf(tile), tile);
        }
        return byId;
    }

    // the editor as high as the sheet can be: the screen under the panel, less what the shell keeps free over and under it
    _fit() {
        const monitor = Main.layoutManager.primaryMonitor;
        const free = this._menu._boxPointer.get_theme_node().get_padding(St.Side.BOTTOM) +
            this._menu._innerBox.get_theme_node().get_padding(St.Side.TOP);
        this._editor.style = `height: ${Math.max(0, monitor.height - Main.panel.height - free)}px;`;
    }

    // whether the focus is on the editor's tiles: only the keyboard puts it there, a touch leaves no focus ring behind
    _focusOnTile() {
        return !!global.stage.key_focus?.tileId;
    }

    enter() {
        if (this._editor || !this._collapse.active || this._collapse.expansion !== 1 || Main.sessionMode.isLocked)
            return false;
        const menu = this._menu;
        const grid = menu._grid;
        const collapse = this._collapse;
        const byKeyboard = global.stage.key_focus === collapse.pager.editButton;
        this._hidden = [grid, collapse.handle, menu._messageList]
            .map(actor => [actor, actor.visible]);
        this._hidden.forEach(([actor]) => (actor.visible = false));
        collapse.pager.setEditing(true);

        this._editor = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL, x_expand: true, reactive: true, can_focus: false,
        });
        this._fit();
        this._widgets = new Map();
        this._tileHeight = 0;
        this._build();
        menu._innerBox.insert_child_below(this._editor, grid);
        this._editor.opacity = isAnimated() ? 0 : 255;
        if (isAnimated()) {
            this._editor.ease({opacity: 255, duration: CROSSFADE_TIME * St.Settings.get().slow_down_factor,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }

        this._ids.push([this._editor, this._editor.connect('key-press-event', (_a, event) => this._onKey(event))]);
        for (const key of [ORDER_KEY, HIDDEN_KEY])
            this._ids.push([this._settings, this._settings.connect(`changed::${key}`, () => this._queueRefresh())]);
        // The menu manager closes the shade on Escape from a capture-phase controller of the menu's actor: this one has to
        // run before it, so the manager's is taken off and put back after it. Without that controller (another shell) the
        // shade still closes on Escape, and leaving the mode with it is right.
        const managers = menu.actor.get_action('popup-manager-key-controller');
        this._escapeKeys = new Clutter.KeyController();
        this._escapeKeys.connect('key-press', () => {
            const [, symbol] = this._escapeKeys.get_key();
            return symbol === Clutter.KEY_Escape ? this._escape() : Clutter.EVENT_PROPAGATE;
        });
        if (managers)
            menu.actor.remove_action(managers);
        menu.actor.add_action_full('atoll-shade-edit-keys', Clutter.EventPhase.CAPTURE, this._escapeKeys);
        if (managers)
            menu.actor.add_action_full('popup-manager-key-controller', Clutter.EventPhase.CAPTURE, managers);
        this._ids.push([{disconnect: () => menu.actor.remove_action(this._escapeKeys)}, 0]);
        this._ids.push([Main.screenShield, Main.screenShield.connect('locked-changed', () => this.leave())]);
        // the keys go to the editor in any case; the ring is on the first tile when the keyboard led here
        if (byKeyboard)
            this._focusFirst();
        else
            this._editor.grab_key_focus();
        return true;
    }

    // out of the mode: the shade's own actors back. A tile lifted is put back where it was lifted from first.
    leave() {
        if (!this._editor)
            return;
        this._endDrag(false, true);
        this._model.cancel();
        for (const [obj, id] of this._ids.splice(0))
            obj.disconnect(id);
        if (this._rebuildIdle)
            GLib.source_remove(this._rebuildIdle);
        this._rebuildIdle = 0;
        this._editor.remove_all_transitions();
        this._editor.destroy();
        this._scroll = null;
        this._editor = this._areas = this._layouts = this._model = this._widgets = null;
        for (const [actor, visible] of this._hidden)
            actor.visible = visible;
        this._hidden = [];
        this._collapse.pager?.setEditing(false);
    }

    destroy() {
        this.leave();
    }

    _makeModel() {
        // the tiles the system hides are ids with no tile to the model: it keeps the ones the keys name
        const byId = this._tilesById();
        return new EditModel([...byId.keys()], this._settings.get_strv(ORDER_KEY), this._settings.get_strv(HIDDEN_KEY));
    }

    _build() {
        const _ = this._;
        const editor = this._editor;
        const gridLayout = this._collapse.layout;
        const columns = Math.max(1, Math.round(gridLayout.nColumns));
        const byId = this._tilesById();
        const first = byId.values().next().value;
        this._tileHeight = first ? first.get_preferred_height(-1)[1] : 56;
        this._model = this._makeModel();

        // the shade's own margins at the sides
        const grid = this._menu._grid;
        const sides = `padding-left: ${grid.margin_left}px; padding-right: ${grid.margin_right}px;`;
        const header = new St.BoxLayout({style: `${sides} padding-bottom: 6px;`, x_expand: true});
        header.add_child(new St.Label({text: _('Edit Quick Settings'), x_expand: true, y_align: Clutter.ActorAlign.CENTER,
            style: 'font-weight: bold; font-size: 120%;'}));
        const done = touchButton({label: _('Done')});
        done.connect('clicked', () => this.leave());
        header.add_child(done);
        editor.add_child(header);
        this._done = done;

        // as wide as the shade, so that the scrollbar is in the margin beside the tiles
        const scroll = new St.ScrollView({style: '-st-vfade-offset: 36px;', overlay_scrollbars: true, y_expand: true, x_expand: true,
            hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC});
        // the margins are a box of their own: the scrolled one clips at its padding, and a lifted tile's shadow with it
        const viewport = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true});
        const content = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true,
            style: `spacing: ${SPACING}px; ${sides} padding-bottom: ${SPACING}px;`});
        viewport.add_child(content);
        scroll.set_child(viewport);
        // the bar ends above the sheet's round corner
        const bar = scroll.get_children().find(c => c instanceof St.ScrollBar &&
            c.orientation === Clutter.Orientation.VERTICAL);
        if (bar)
            bar.style = 'margin-bottom: 20px;';
        this._scroll = scroll;
        this._scrollPan = scroll.get_actions().find(a => a instanceof Clutter.PanGesture) ?? null;
        editor.add_child(scroll);

        this._layouts = {};
        this._areas = {};
        for (const area of ['shown', 'hidden']) {
            const heading = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true,
                style: area === 'hidden' ? 'padding-top: 6px;' : ''});
            heading.add_child(new St.Label({text: area === 'shown' ? _('Shown') : _('Hidden'), style: 'font-weight: bold;'}));
            if (area === 'shown') {
                // which tiles the collapsed row has (_layoutTiles writes the number)
                this._rowNote = new St.Label({style: 'font-size: 90%;', opacity: 170});
                this._rowNote.clutter_text.line_wrap = true;
                heading.add_child(this._rowNote);
            }
            content.add_child(heading);
            const layout = new SlotLayout({columns, spacing: gridLayout.columnSpacing, tileHeight: this._tileHeight,
                minRows: area === 'hidden' ? 1 : 0});
            const widget = new St.Widget({layout_manager: layout, x_expand: true});
            // a tap on the area itself (not on a tile): the lifted tile goes to its end
            const background = new St.Button({reactive: true, can_focus: false});
            background.connect('clicked', () => this._tapArea(area));
            layout.background = background;
            widget.add_child(background);
            this._layouts[area] = layout;
            this._areas[area] = widget;
            content.add_child(widget);
        }
        const reset = touchButton({label: _('Reset'), edge: 'start'});
        reset.x_align = Clutter.ActorAlign.START;
        reset.connect('clicked', () => {
            this._model.cancel();
            this._settings.reset(ORDER_KEY);
            this._settings.reset(HIDDEN_KEY);
            this._refresh();
        });
        content.add_child(reset);
        this._reset = reset;
        this._layoutTiles();
        this._attachDrag();
    }

    // the edit tile of ID: icon and title in the tile shape, neutral, with no menu and no toggle
    _widgetFor(id, tile) {
        let widget = this._widgets.get(id);
        if (widget)
            return widget;
        const icon = new St.Icon({style_class: 'quick-toggle-icon', y_align: Clutter.ActorAlign.CENTER});
        if (tile)
            followIcon(tile, icon);
        const title = new St.Label({style_class: 'quick-toggle-title', text: tile?.title ?? id, x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        const box = new St.BoxLayout({x_expand: true});
        box.add_child(icon);
        box.add_child(title);
        widget = new St.Button({style_class: 'quick-toggle button', can_focus: true, child: box, x_expand: true,
            style: 'min-width: 0;'});
        widget.tileId = id;
        widget.connect('clicked', () => this._tapTile(id));
        // the tile in focus is in view
        widget.connect('key-focus-in', () => this._scroll && ensureActorVisibleInScrollView(this._scroll, widget));
        this._widgets.set(id, widget);
        return widget;
    }

    // the areas' children from the model, the tiles' states and names
    _layoutTiles() {
        const byId = this._tilesById();
        const model = this._model;
        for (const area of ['shown', 'hidden']) {
            const widget = this._areas[area];
            const wanted = model[area].map(id => this._widgetFor(id, byId.get(id)));
            for (const child of widget.get_children().filter(c => c !== this._layouts[area].background && !wanted.includes(c)))
                widget.remove_child(child);
            wanted.forEach((child, i) => {
                if (child.get_parent() !== widget) {
                    child.get_parent()?.remove_child(child);
                    widget.add_child(child);
                }
                widget.set_child_at_index(child, i + 1);
            });
            wanted.forEach((child, i) => {
                const tile = byId.get(child.tileId);
                const lifted = model.lifted === child.tileId;
                // a tile whose title is cut short for the room it has says its whole name
                const name = tile?.fullTitle ?? tile?.title ?? child.tileId;
                child.accessible_name = lifted
                    ? fmt(this._('%s, picked up'), name)
                    : fmt(area === 'shown' ? this._('%s, %d of %d, shown') : this._('%s, %d of %d, hidden'),
                        name, i + 1, wanted.length);
                child.opacity = this._drag?.widget === child ? 0 : 255;
                child.style = `min-width: 0;${lifted ? ' box-shadow: 0 6px 14px rgba(0, 0, 0, 0.45);' : ''}`;
            });
            widget.queue_relayout();
        }
        this._rowNote.text = fmt(this._('The first %d stay when collapsed'), this._collapse.rowCount);
        // with no hidden tile the area is a drop zone that says so
        const empty = this._model.hidden.length === 0;
        const zone = this._layouts.hidden.background;
        zone.label = empty ? this._('Drag tiles here to hide them') : '';
        zone.style = empty ? 'border-radius: 999px; background-color: rgba(127, 127, 127, 0.12); font-size: 90%;' : '';
    }


    // ---- the drag: hold, lift, follow, slide, edge scroll, drop (or cancel) ----

    // A hold of LIFT_HOLD on an edit tile lifts it; from then the same touch drags it. A move before the hold is a scroll
    // and does nothing here. The gestures sit on the editor, never on the tiles (a tile that changes its area would lose
    // its touch), and run beside each other and beside the areas' own scroll.
    _attachDrag() {
        const editor = this._editor;
        const hold = new Clutter.LongPressGesture({long_press_duration_ms: LIFT_HOLD, cancel_threshold: HOLD_SLOP});
        const pan = new Clutter.PanGesture();
        hold.can_not_cancel(pan);
        pan.can_not_cancel(hold);
        if (this._scrollPan) {
            hold.can_not_cancel(this._scrollPan);
            pan.can_not_cancel(this._scrollPan);
            this._scrollPan.can_not_cancel(pan);
        }
        hold.connect('recognize', () => this._lift(hold));
        hold.connect('end', () => this._holdEnded());
        pan.connect('pan-update', g => this._dragMove(g));
        pan.connect('end', g => this._dragEnd(g));
        pan.connect('cancel', () => this._dragCancel());
        editor.add_action(hold);
        editor.add_action(pan);
    }

    // the edit tile under X, Y on the stage
    _tileAt(x, y) {
        for (const widget of this._widgets.values()) {
            const e = extentsOf(widget);
            if (widget.mapped && x >= e.x && x <= e.x + e.w && y >= e.y && y <= e.y + e.h)
                return widget;
        }
        return null;
    }

    // where a touch of GESTURE is, on the stage
    _touchAt(gesture) {
        const [x, y] = gesture.get_point_event(0).get_coords();
        return [x, y];
    }

    _lift(hold) {
        if (this._drag || this._model.lifted)
            return;
        const [x, y] = this._touchAt(hold);
        const widget = this._tileAt(x, y);
        if (!widget)
            return;
        const id = widget.tileId;
        this._model.lift(id);
        const [wx, wy] = widget.get_transformed_position();
        const clone = new Clutter.Clone({source: widget, reactive: false});
        clone.set_size(widget.width, widget.height);
        clone.set_position(wx, wy);
        clone.set_pivot_point(0.5, 0.5);
        Main.uiGroup.add_child(clone);
        if (this._scrollPan)
            this._scrollPan.enabled = false;
        this._drag = {widget, id, clone, grab: [x - wx, y - wy], finger: [x, y], velocity: [0, 0], area: null, idle: 0,
            scrolled: false};
        this._drag.area = this._model.where(id)[0];
        // the lifted look: the shadow is the style, switched; the scale eases unless the animations are off
        widget.opacity = 0;
        clone.style = 'box-shadow: 0 8px 18px rgba(0, 0, 0, 0.5);';
        if (St.Settings.get().enable_animations) {
            clone.ease({scale_x: LIFT_SCALE, scale_y: LIFT_SCALE, duration: LIFT_TIME * St.Settings.get().slow_down_factor,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }
        this._layoutTiles();
        this._edgeTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => this._edgeTick());
        this._lastTick = GLib.get_monotonic_time();
    }

    // the finger went up after a hold with no move: put down where it was, nothing written
    _holdEnded() {
        if (this._drag && !this._drag.moved)
            this._endDrag(false);
    }

    _dragMove(gesture) {
        const drag = this._drag;
        if (!drag)
            return;
        drag.finger = this._touchAt(gesture);
        drag.moved = true;
        this._follow();
    }

    // the clone one to one under the finger; the gap to the slot the clone's centre is in
    _follow() {
        const drag = this._drag;
        const [fx, fy] = drag.finger;
        drag.clone.set_position(fx - drag.grab[0], fy - drag.grab[1]);
        const cx = fx - drag.grab[0] + drag.clone.width / 2;
        const cy = fy - drag.grab[1] + drag.clone.height / 2;
        const target = this._slotAt(cx, cy);
        if (target)
            this._moveGap(target[0], target[1]);
    }

    // the area and the slot at CX, CY on the stage; the gap's own slot while the centre is not clearly in another
    _slotAt(cx, cy) {
        const model = this._model;
        const shown = extentsOf(this._areas.shown);
        const area = cy > shown.y + shown.h + 8 ? 'hidden' : 'shown';
        const ext = extentsOf(this._areas[area]);
        const layout = this._layouts[area];
        const [current] = model.where(model.lifted);
        const count = this._areas[area].get_children().filter(c => c !== layout.background).length;
        const last = area === current ? count - 1 : count;
        const col = Math.max(0, Math.min(layout.columns - 1, Math.floor((cx - ext.x) / ((ext.w + layout.spacing) / layout.columns))));
        const row = Math.max(0, Math.floor((cy - ext.y) / (layout.tileHeight + layout.spacing)));
        const index = Math.min(last, row * layout.columns + col);
        const at = model.where(model.lifted);
        if (area === at[0] && index === at[1])
            return null;
        // a quarter of a tile's shorter side into the new slot before the gap moves there
        const hysteresis = Math.min(layout.tileHeight, ext.w / layout.columns) / 4;
        const [bx, by, bw, bh] = layout.slotBox(Math.min(index, count), ext.w);
        const inside = cx >= ext.x + bx + hysteresis && cx <= ext.x + bx + bw - hysteresis &&
            cy >= ext.y + by + hysteresis && cy <= ext.y + by + bh - hysteresis;
        // past the last slot there is no box to be inside of
        return inside || index >= count ? [area, index] : null;
    }

    // the gap to AREA at INDEX: the tiles between slide to their new slots
    _moveGap(area, index) {
        const before = new Map([...this._widgets].map(([id, w]) => [id, w.get_transformed_position()]));
        this._model.place(area, index);
        this._layoutTiles();
        if (!St.Settings.get().enable_animations)
            return;
        // the new slots, from the layouts: the tiles' places before the move are where they were drawn
        for (const [id, widget] of this._widgets) {
            if (id === this._drag.id)
                continue;
            const [a, i] = this._model.where(id);
            const ext = extentsOf(this._areas[a]);
            const [sx, sy] = this._layouts[a].slotBox(i, ext.w);
            const old = before.get(id);
            const dx = old[0] - (ext.x + sx);
            const dy = old[1] - (ext.y + sy);
            if (Math.abs(dx) < 1 && Math.abs(dy) < 1)
                continue;
            widget.remove_transition('translation-x');
            widget.remove_transition('translation-y');
            widget.set_translation(dx, dy, 0);
            widget.ease({translation_x: 0, translation_y: 0, duration: SLIDE_TIME * St.Settings.get().slow_down_factor,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        }
    }

    // while a tile is near the sheet's top or bottom edge the areas scroll by themselves
    _edgeTick() {
        const drag = this._drag;
        if (!drag)
            return GLib.SOURCE_REMOVE;
        const now = GLib.get_monotonic_time();
        const dt = (now - this._lastTick) / 1000;
        this._lastTick = now;
        const view = extentsOf(this._scroll);
        const speed = edgeScroll(drag.finger[1] - view.y, view.h);
        if (speed) {
            const adj = this._scroll.vadjustment;
            const value = Math.max(0, Math.min(adj.upper - adj.page_size, adj.value + speed * dt));
            if (value !== adj.value) {
                adj.value = value;
                this._follow();
            }
        }
        return GLib.SOURCE_CONTINUE;
    }

    _dragEnd(gesture) {
        if (!this._drag)
            return;
        const velocity = gesture.get_velocity();
        this._drag.velocity = [velocity.get_x(), velocity.get_y()];
        this._endDrag(true);
    }

    _dragCancel() {
        if (this._drag)
            this._endDrag(false);
    }

    // The drag over: DROP true writes the keys at once (not after the settle, so a quick second drag works on current
    // state) and the clone settles into the gap on a spring that starts with the finger's velocity; false puts the gap
    // back where the tile was lifted from and the clone eases there. IMMEDIATE (leaving the mode) skips the motion.
    _endDrag(drop, immediate = false) {
        const drag = this._drag;
        if (!drag)
            return;
        this._drag = null;
        if (this._edgeTimer)
            GLib.source_remove(this._edgeTimer);
        this._edgeTimer = 0;
        if (this._scrollPan)
            this._scrollPan.enabled = true;
        this._dragEnded = GLib.get_monotonic_time();
        if (drop)
            this._finish(this._model.drop());
        else
            this._model.cancel();
        this._layoutTiles();
        const {widget, clone} = drag;
        const settle = () => {
            clone.destroy();
            if (this._editor)
                this._layoutTiles();
        };
        if (immediate || !this._editor) {
            settle();
            return;
        }
        // the gap's place on the stage, after the layout: the slot's box in its area
        const [area, index] = this._model.where(drag.id);
        const ext = extentsOf(this._areas[area]);
        const [sx, sy] = this._layouts[area].slotBox(index, ext.w);
        const to = [ext.x + sx, ext.y + sy];
        const from = clone.get_position();
        const settings = St.Settings.get();
        if (!settings.enable_animations) {
            clone.set_position(...to);
            clone.set_scale(1, 1);
            settle();
            return;
        }
        let springs;
        let duration;
        if (drop) {
            springs = [0, 1].map(i => new Spring({from: from[i], to: to[i], velocity: drag.velocity[i], ...DROP_SPRING}));
            duration = Math.max(...springs.map(sp => sp.duration), 1);
        } else {
            springs = null;
            duration = SNAP_BACK_TIME;
        }
        widget.opacity = 0;
        const timeline = new Clutter.Timeline({actor: clone, duration: Math.round(duration * settings.slow_down_factor),
            progress_mode: Clutter.AnimationMode.LINEAR});
        timeline.connect('new-frame', () => {
            const ms = timeline.get_elapsed_time() / settings.slow_down_factor;
            const t = Math.min(1, ms / duration);
            if (springs) {
                clone.set_position(springs[0].valueAt(ms), springs[1].valueAt(ms));
            } else {
                const e = 1 - (1 - t) * (1 - t);
                clone.set_position(from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e);
            }
            const scale = LIFT_SCALE + (1 - LIFT_SCALE) * Math.min(1, ms / LIFT_TIME);
            clone.set_scale(Math.min(clone.scale_x, scale), Math.min(clone.scale_y, scale));
        });
        timeline.connect('stopped', () => settle());
        timeline.start();
    }

    _tapTile(id) {
        // the release of a hold or a drag is no tap
        if (this._drag || GLib.get_monotonic_time() - (this._dragEnded ?? -1e9) < 400000)
            return;
        const model = this._model;
        const byKeyboard = this._focusOnTile();
        if (!model.lifted) {
            model.lift(id);
        } else if (model.lifted === id) {
            this._finish(model.drop());
        } else {
            const [area, index] = model.where(id);
            model.place(area, index);
            this._finish(model.drop());
        }
        this._layoutTiles();
        if (byKeyboard)
            this._widgets.get(id)?.grab_key_focus();
    }

    // a tap on an area's background: the lifted tile goes to the end of it
    _tapArea(area) {
        const model = this._model;
        if (!model.lifted)
            return;
        model.place(area, model[area].length);
        this._finish(model.drop());
        this._layoutTiles();
    }

    // a drop: the keys written at once, so that nothing waits on a later step
    _finish(keys) {
        if (!keys)
            return;
        this._writing = true;
        this._settings.set_strv(ORDER_KEY, keys.order);
        this._settings.set_strv(HIDDEN_KEY, keys.hidden);
        this._writing = false;
    }

    _queueRefresh() {
        if (this._writing || this._rebuildIdle)
            return;
        this._rebuildIdle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._rebuildIdle = 0;
            this.refresh();
            return GLib.SOURCE_REMOVE;
        });
    }

    // the keys, the tiles or the row's size changed from outside: the lists again, a lifted tile aside
    refresh() {
        if (!this._editor)
            return;
        this._fit();
        if (!this._model.lifted)
            this._refresh();
    }

    _refresh() {
        const lifted = this._model.lifted;
        this._model = this._makeModel();
        if (lifted)
            this._model.lift(lifted);
        for (const [id, widget] of [...this._widgets]) {
            if (!this._model.where(id)) {
                widget.destroy();
                this._widgets.delete(id);
            }
        }
        this._layoutTiles();
    }

    _focusFirst() {
        (this.shownTiles[0] ?? this._done).grab_key_focus();
    }

    _focusStep(delta) {
        const tiles = [...this.shownTiles, ...this.hiddenTiles];
        if (!tiles.length)
            return;
        const at = tiles.indexOf(global.stage.key_focus);
        tiles[Math.max(0, Math.min(tiles.length - 1, (at < 0 ? 0 : at + delta)))].grab_key_focus();
    }

    // arrows: the focus between tiles; with a tile lifted, the tile by that many slots, into the other area at the ends
    _move(delta) {
        const model = this._model;
        if (!model.lifted) {
            this._focusStep(delta);
            return;
        }
        const [area, index] = model.where(model.lifted);
        let target = index + delta;
        if (area === 'shown' && target > model.shown.length - 1 && delta > 0)
            model.place('hidden', 0);
        else if (area === 'hidden' && target < 0 && delta < 0)
            model.place('shown', model.shown.length);
        else
            model.place(area, Math.max(0, target));
        this._layoutTiles();
        this._widgets.get(model.lifted)?.grab_key_focus();
    }

    // Escape puts a lifted tile back; with none lifted it leaves the mode
    _escape() {
        if (!this._editor)
            return Clutter.EVENT_PROPAGATE;
        if (this._drag) {
            this._endDrag(false);
        } else if (this._model.lifted) {
            const id = this._model.lifted;
            const byKeyboard = this._focusOnTile();
            this._model.cancel();
            this._layoutTiles();
            if (byKeyboard)
                this._widgets.get(id)?.grab_key_focus();
        } else {
            this.leave();
        }
        return Clutter.EVENT_STOP;
    }

    _onKey(event) {
        const columns = this._layouts.shown.columns;
        const rtl = this._editor.text_direction === Clutter.TextDirection.RTL;
        switch (event.get_key_symbol()) {
        case Clutter.KEY_Left:
            this._move(rtl ? 1 : -1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Right:
            this._move(rtl ? -1 : 1);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Up:
            this._move(-columns);
            return Clutter.EVENT_STOP;
        case Clutter.KEY_Down:
            this._move(columns);
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }
}
