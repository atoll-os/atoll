// The quick settings' tiles by id: the order they show in and the ones that do not show (plan: docs/plans/shade-collapse.md,
// phase 1, #115). Two keys of shell@atoll's schema say it, quick-settings-tile-order and quick-settings-hidden-tiles; nothing
// in here writes them (the edit mode of a later phase will). The shell's own order is the default of the order key.
//
// Only the toggles are tiles: the items of column span 1 (QuickToggle and QuickMenuToggle). The system row, the sliders and
// the background-apps item keep their places and are named by no key.
//
// What the shell does is not undone by a key: it shows and hides tiles itself (a Bluetooth tile with no adapter). The part
// remembers what the system last asked of each tile (notify::visible) and shows a tile only when the system wants it and the
// key does not hide it. Limit: a system that hides a tile this part already hides leaves no notify (the actor is invisible
// already), so that one request is not seen; the tile then shows again on unhiding, until the system's next change.
import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import {QuickMenuToggle, QuickToggle} from 'resource:///org/gnome/shell/ui/quickSettings.js';

// Whether CHILD of the quick settings' GRID is a tile: a QuickToggle or a QuickMenuToggle (no subclass of the other) of
// column span 1.
export function isTile(grid, child) {
    if (!(child instanceof QuickToggle || child instanceof QuickMenuToggle))
        return false;
    try {
        const span = grid.layout_manager.get_child_meta?.(grid, child)?.column_span;
        return span === undefined || span === 1;
    } catch {
        return true;
    }
}

export const ORDER_KEY = 'quick-settings-tile-order';
export const HIDDEN_KEY = 'quick-settings-hidden-tiles';

// The shell's own toggles by the name of their class to the id the keys use. Read from GNOME Shell 51.1 (Fedora's build):
// RotationToggle, RfkillToggle, DoNotDisturbToggle, DarkModeToggle and NightLightToggle. The others (NM*, Bluetooth, power
// profile) are written from memory and are checked by shade-tiles.sh on GNOME Shell Mobile only. An Atoll tile carries its id
// itself (item.tileId); one in neither is known by its class's name, and a rename upstream is a new id (the tiles test on the
// built shell fails on it).
export const TILE_IDS = {
    NMWirelessToggle: 'wifi',
    NMModemToggle: 'mobile-data',
    NMWiredToggle: 'wired',
    NMBluetoothToggle: 'bluetooth-tethering',
    NMVpnToggle: 'vpn',
    BluetoothToggle: 'bluetooth',
    RfkillToggle: 'airplane-mode',
    RotationToggle: 'auto-rotate',
    DarkModeToggle: 'dark-style',
    NightLightToggle: 'night-light',
    PowerProfilesToggle: 'power-mode',
    DoNotDisturbToggle: 'do-not-disturb',
    KeyboardBrightnessToggle: 'keyboard-backlight',
    // GNOME Shell Mobile's own (status/flashlight.js), a QuickMenuToggle; Atoll's is atoll.flashlight
    FlashlightToggle: 'flashlight',
};

// A pure function of the ids: the order they show in. First the ids of `order` that exist, in that order; then every other
// existing one, in `existing`'s order; the hidden ones left out. Returns {shown, all}: `all` still has the hidden ones
// (their place, for the grid's child order).
export function resolveOrder(existing, order, hidden) {
    const have = new Set(existing);
    const named = [];
    for (const id of order) {
        if (have.has(id) && !named.includes(id))
            named.push(id);
    }
    const all = [...named, ...existing.filter(id => !named.includes(id))];
    return {all, shown: all.filter(id => !hidden.includes(id))};
}

// Where each tile must stand: `children` (the grid's, in order) with the tiles' places filled by `tiles` in the wanted order
// and everything else where it is. A pure function of the lists.
export function placeTiles(children, tiles, isTile) {
    const wanted = [...tiles];
    return children.map(c => isTile(c) ? wanted.shift() : c);
}

// the id the keys use for TILE: its own tileId, else the table's for its class, else the class's name
export function tileIdOf(tile) {
    if (tile.tileId)
        return tile.tileId;
    const name = tile.constructor.name;
    return TILE_IDS[name] ?? name;
}

// ICON (an St.Icon) shows TILE's icon from now on, until ICON is destroyed. A QuickToggle fills `gicon` and `icon-name` from
// each other; a QuickMenuToggle has only the one it was given and null in the other, so both are followed.
export function followIcon(tile, icon) {
    const sync = () => {
        if (tile.gicon || !tile.icon_name)
            icon.gicon = tile.gicon;
        else
            icon.icon_name = tile.icon_name;
    };
    tile.connectObject('notify::gicon', sync, 'notify::icon-name', sync, icon);
    sync();
}

export class ShadeTiles {
    // @menu: the quick settings' menu (QuickSettingsMenu); @settings: shell@atoll's Gio.Settings
    constructor({menu, settings}) {
        this._settings = settings;
        this._grid = menu?._grid ?? null;
        this._records = new Map();   // tile -> {seq, wanted, ids: signal ids}
        this._seq = 0;
        this._applying = false;
        this._idle = 0;
        this._ids = [];
        if (!this._grid) {
            console.log('Atoll: shadetiles: the quick settings have no grid (menu._grid): order and hiding stay off');
            return;
        }
        for (const child of this._grid.get_children()) {
            if (this._isTile(child))
                this._track(child);
        }
        // the shell sets a new item's column span after add_child, so a child is classified only when the shell is done
        // (a background-apps item of span 2 reads as span 1 inside child-added)
        this._ids.push([this._grid, this._grid.connect('child-added', () => this._later())]);
        this._ids.push([this._grid, this._grid.connect('child-removed', (_g, child) => {
            this._untrack(child);
        })]);
        for (const key of [ORDER_KEY, HIDDEN_KEY])
            this._ids.push([this._settings, this._settings.connect(`changed::${key}`, () => this.apply())]);
        this.apply();
    }

    // a toggle of one column; the system row, the sliders and the background-apps item are not
    _isTile(child) {
        return isTile(this._grid, child);
    }

    tileId(tile) {
        return tileIdOf(tile);
    }

    // whether the system shows TILE, whatever the hidden key says
    wants(tile) {
        return this._records.get(tile)?.wanted ?? tile.visible;
    }

    // the ids of the tiles now in the grid, in the shell's order
    get ids() {
        return [...this._records.entries()].sort((a, b) => a[1].seq - b[1].seq).map(([tile]) => this.tileId(tile));
    }

    _track(tile) {
        if (this._records.has(tile))
            return;
        const record = {seq: this._seq++, wanted: tile.visible, applied: tile.visible, ids: []};
        record.ids.push(tile.connect('notify::visible', () => {
            // a notify of this part's own change may come after apply() is done (Clutter holds the notifies of a
            // show or hide back): it carries the value this part set, and the system's change does not
            if (this._applying || tile.visible === record.applied)
                return;
            record.wanted = tile.visible;
            this.apply();
        }));
        record.ids.push(tile.connect('destroy', () => this._records.delete(tile)));
        this._records.set(tile, record);
    }

    _untrack(tile) {
        const record = this._records.get(tile);
        if (!record)
            return;
        for (const id of record.ids)
            GObject.signal_handler_is_connected(tile, id) && tile.disconnect(id);
        this._records.delete(tile);
    }

    // after the shell is done adding the indicator that added this tile
    _later() {
        if (this._idle)
            return;
        this._idle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._idle = 0;
            this.apply();
            return GLib.SOURCE_REMOVE;
        });
    }

    // the grid's children in `tiles`' order where the tiles stand; nothing moves if it is so already
    _order(tiles) {
        const children = this._grid.get_children();
        const target = placeTiles(children, tiles, c => this._records.has(c));
        const first = target.findIndex((c, i) => c !== children[i]);
        if (first < 0)
            return;
        // raised to the top one after the other, from the first place that differs: the last raised is the top
        for (const child of target.slice(first))
            this._grid.set_child_above_sibling(child, null);
    }

    // tracks the tiles that came, and lets go of a child that turned out to be no tile (a hidden one shows as the system asked)
    _sync() {
        for (const child of this._grid.get_children()) {
            if (this._isTile(child)) {
                this._track(child);
            } else if (this._records.has(child)) {
                child.visible = this._records.get(child).wanted;
                this._untrack(child);
            }
        }
    }

    apply() {
        if (!this._grid || this._applying)
            return;
        this._applying = true;
        try {
            this._sync();
            const byId = new Map();
            const inShellOrder = [...this._records.entries()].sort((a, b) => a[1].seq - b[1].seq).map(([tile]) => tile);
            for (const tile of inShellOrder) {
                const id = this.tileId(tile);
                if (!byId.has(id))
                    byId.set(id, tile);
            }
            const hidden = this._settings.get_strv(HIDDEN_KEY);
            const {all} = resolveOrder([...byId.keys()], this._settings.get_strv(ORDER_KEY), hidden);
            // a tile whose id another one has too (two of one kind) follows it
            const ordered = [];
            for (const id of all) {
                ordered.push(byId.get(id));
                ordered.push(...inShellOrder.filter(t => t !== byId.get(id) && this.tileId(t) === id));
            }
            this._order(ordered);
            for (const [tile, record] of this._records) {
                record.applied = record.wanted && !hidden.includes(this.tileId(tile));
                tile.visible = record.applied;
            }
        } finally {
            this._applying = false;
        }
    }

    // the shell's order and the system's visibility again
    destroy() {
        if (this._idle)
            GLib.source_remove(this._idle);
        this._idle = 0;
        for (const [obj, id] of this._ids.splice(0))
            obj.disconnect(id);
        if (!this._grid)
            return;
        this._applying = true;
        const inShellOrder = [...this._records.entries()].sort((a, b) => a[1].seq - b[1].seq).map(([tile]) => tile);
        this._order(inShellOrder);
        for (const [tile, record] of this._records) {
            record.applied = record.wanted;
            tile.visible = record.wanted;
        }
        for (const tile of [...this._records.keys()])
            this._untrack(tile);
        this._applying = false;
    }
}
