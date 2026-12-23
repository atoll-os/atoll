// A letter key of GNOME's on-screen keyboard shows its letter on a card above the finger while it is pressed. GNOME
// Shell Mobile lifts the key itself, by 34 px, which a finger still covers; that is undone. Neither happens in a field
// that hides its text: the card would show a password to who looks on.
//
// The shell gives an extension no hook for its keys, nor their class: Keyboard._addRowKeys(), which makes every
// layout's, is laid over, and each key's signals are listened to from there on. Its own handlers come first.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Keyboard from 'resource:///org/gnome/shell/ui/keyboard.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// a quick tap's card is still seen: it stays this long after the finger is gone
const LINGER_MS = 70;
const MIN_WIDTH = 48;
const HEIGHT = 56;
// between the card and its key
const GAP = 4;
// the key's own colours, so that it follows the theme; the shadow sets it off from the keys behind it
const STYLE = 'font-size: 28px; font-weight: normal; border-radius: 12px; box-shadow: 0 2px 6px 1px rgba(0, 0, 0, 0.45);';

export class KeyPreview {
    constructor() {
        this._keys = new Set();
        this._key = null;
        this._lingerId = 0;

        this._card = new St.Label({style_class: 'keyboard-key', style: STYLE, visible: false});
        this._card.add_style_pseudo_class('active');
        this._card.clutter_text.set({
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
            y_expand: true,
        });
        // over the keyboard, whose own box would take the card's size for its own
        Main.uiGroup.insert_child_above(this._card, Main.layoutManager.keyboardBox.get_parent());

        const proto = Keyboard.Keyboard.prototype;
        const original = proto._addRowKeys;
        const add = key => this._add(key);
        this._addRowKeys = original;
        this._laidOver = function (keys, layout, ...rest) {
            const result = original.call(this, keys, layout, ...rest);
            // a row: [key, left, top, width, height] of each key
            for (const [key] of layout._rows?.at(-1) ?? [])
                add(key);
            return result;
        };
        proto._addRowKeys = this._laidOver;
        // the keyboard that is there already
        for (const page of Object.values(Main.keyboard._keyboard?._layers ?? {}))
            this._addAll(page);

        this._visibilityId = Main.keyboard.connect('visibility-changed', () => this._hide());
    }

    destroy() {
        // laid over once more since: then only without effect
        const proto = Keyboard.Keyboard.prototype;
        if (proto._addRowKeys === this._laidOver)
            proto._addRowKeys = this._addRowKeys;
        Main.keyboard.disconnect(this._visibilityId);
        this._hide();
        for (const key of this._keys)
            key.disconnectObject(this);
        this._keys = null;
        this._card.destroy();
        this._card = null;
    }

    _addAll(actor) {
        if (actor.keyButton)
            this._add(actor);
        else
            actor.get_children().forEach(child => this._addAll(child));
    }

    _add(key) {
        // the keys that the shell lifts
        if (!this._keys || this._keys.has(key) || !key._commitString || key._commitString === ' ')
            return;
        this._keys.add(key);
        key.connectObject(
            'pressed', () => this._show(key),
            'released', () => this._linger(key),
            'cancelled', () => this._hide(key),
            // where its accents open, if it has any
            'long-press', () => key._extendedKeys?.length && this._hide(key),
            'destroy', () => {
                this._hide(key);
                this._keys?.delete(key);
            }, this);
    }

    // whether the field hides what is typed
    _hidden() {
        const {content_purpose: purpose, content_hints: hints} = Main.inputMethod;
        const {PASSWORD, PIN} = Clutter.InputContentPurpose;
        const {HIDDEN_TEXT, SENSITIVE_DATA} = Clutter.InputContentHintFlags;
        // not every Clutter has PIN
        return purpose === PASSWORD || (PIN !== undefined && purpose === PIN) ||
            !!((hints ?? 0) & (HIDDEN_TEXT | SENSITIVE_DATA));
    }

    _show(key) {
        this._hide();
        key.translation_y = 0;
        if (this._hidden())
            return;

        const {origin, size} = key.keyButton.get_transformed_extents();
        const width = Math.max(MIN_WIDTH, size.width);
        const monitor = Main.layoutManager.primaryMonitor;
        const x = Math.clamp(origin.x + (size.width - width) / 2, monitor.x, monitor.x + monitor.width - width);
        const y = Math.max(monitor.y, origin.y - GAP - HEIGHT);

        this._key = key;
        this._card.text = key.keyButton.label;
        this._card.set_position(Math.round(x), Math.round(y));
        this._card.set_size(Math.round(width), HEIGHT);
        this._card.show();
    }

    _linger(key) {
        if (this._key !== key || this._lingerId)
            return;
        this._lingerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, LINGER_MS, () => {
            this._lingerId = 0;
            this._hide();
            return GLib.SOURCE_REMOVE;
        });
    }

    // @key: only if the card is this one's, not another finger's
    _hide(key = this._key) {
        if (this._key !== key)
            return;
        if (this._lingerId)
            GLib.source_remove(this._lingerId);
        this._lingerId = 0;
        this._key = null;
        this._card.hide();
    }
}
