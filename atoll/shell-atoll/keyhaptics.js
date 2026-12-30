// Copied from VibeOS's shell extension (extension/keyhaptics.js at 772f20d3), GPL-2.0-or-later; Copyright 2026 pulpoff and
// Pascal Garber. Changes for Atoll: no key click (VibeOS's sounds.js) and no pause for VibeOS's own keyboard; it starts
// feedbackd itself; the feedback is GNOME Shell's, not vibeos.Shell's; and a new layout's key is found among the rows it
// collects, as its keys become its children only later (finishLayout()): a keyboard made after this part had no ticks.
// And the steps of the text cursor tick, too, when a finger slides on the space bar (Atoll's shell, _moveCursor()).
//
// The on-screen keyboard's keys tick under the finger as it lands, as Gboard's do: feedbackd's shortest effect.
//
// The shell's Key class is not exported, so its press() is patched on the prototype of the first key a layout gets:
// Keyboard._addRowKeys builds every layout's keys (letters, shift, backspace, enter, the space bar), and a keyboard
// that already exists has its current layout looked through at once.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Keyboard from 'resource:///org/gnome/shell/ui/keyboard.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// one tick under the finger, for other parts, too
export function tick() {
    Gio.DBus.session.call('org.sigxcpu.Feedback', '/org/sigxcpu/Feedback', 'org.sigxcpu.Feedback',
        'TriggerFeedback', new GLib.Variant('(ssa{sv}i)', ['org.gnome.Shell', 'button-released', {}, -1]),
        null, Gio.DBusCallFlags.NONE, -1, null, null);
}

// nothing else in the session starts feedbackd: the shell's own feedback only finds it running
function startFeedbackd() {
    Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
        'StartServiceByName', new GLib.Variant('(su)', ['org.sigxcpu.Feedback', 0]), null,
        Gio.DBusCallFlags.NONE, -1, null, null);
}

function findKey(actor) {
    if (!actor)
        return null;
    if (typeof actor.press === 'function' && actor.keyButton)
        return actor;
    for (const child of actor.get_children()) {
        const key = findKey(child);
        if (key)
            return key;
    }
    return null;
}

export class KeyHaptics {
    constructor() {
        startFeedbackd();
        const proto = Keyboard.Keyboard.prototype;
        const addRowKeys = proto._addRowKeys;
        this._addRowKeys = addRowKeys;
        const patch = key => this._patch(key);
        proto._addRowKeys = function (keys, layout, ...rest) {
            const result = addRowKeys.call(this, keys, layout, ...rest);
            // a row: [key, left, top, width, height] of each key
            patch(layout._rows?.at(-1)?.[0]?.[0]);
            return result;
        };
        this._patch(findKey(Main.keyboard._keyboard));

        // Only Atoll's shell has it
        const moveCursor = proto._moveCursor;
        this._moveCursor = moveCursor;
        if (moveCursor) {
            proto._moveCursor = function (...args) {
                tick();
                return moveCursor.apply(this, args);
            };
        }
    }

    _patch(key) {
        if (this._keyProto || !key)
            return;
        this._keyProto = Object.getPrototypeOf(key);
        const press = this._keyProto.press;
        this._press = press;
        this._keyProto.press = function () {
            tick();
            return press.call(this);
        };
    }

    destroy() {
        Keyboard.Keyboard.prototype._addRowKeys = this._addRowKeys;
        if (this._moveCursor)
            Keyboard.Keyboard.prototype._moveCursor = this._moveCursor;
        if (this._keyProto)
            this._keyProto.press = this._press;
        this._keyProto = null;
    }
}
