// Copied from VibeOS's shell extension (extension/oskfocus.js at 772f20d3, with the fix of c47dc89a), GPL-2.0-or-later;
// Copyright 2026 pulpoff and Pascal Garber. Changes for Atoll:
// - the caret is the input method's ('cursor-location-changed', as VibeOS's keyboard reads it), for the field that
//   has the focus. VibeOS reads the keyboard's _focusTracker._rect, which GNOME Shell 51's FocusTracker does not have,
//   so there a tap anywhere in the window brought the keys up, also on a button that left the field its focus;
// - the keyboard's own swipe down counts its finger gone here (_watchSwipe): VibeOS's keyboard, which Atoll does not
//   run, calls gestureTookTouches itself. Without it the keys, swiped away, counted as open for up to 2 s more, and a
//   tap on the field did not bring them back;
// - a close held because the field lost the focus is dropped if a field has it again (_closeHeld). After a
//   swipe home that is given up the shell opens the keys again, but the app takes its focus back a moment later: a close
//   came in between, was held, as the gesture had kept the finger's lift, and took the keys away 2 s later;
// - the input method's focus alone is no text field (_field). A GTK window whose search entry takes what is typed
//   anywhere in it (key-capture-widget: Weather's places, the contacts in Calls, Settings, Web's tabs) has it with
//   the real focus on a row or a button, and the keys came up where nobody was to type. Such a focus has the hint
//   INHIBIT_OSK with Atoll's GTK (patches/gtk4, 0008). With another GTK it is only told by a caret without a height,
//   which it has as long as the entry cannot be seen;
// - a finger is counted when it comes down, by an event filter (_onArrival), not with the stage's 'captured-event'.
//   mutter hands a touch to the app the moment it comes, but keeps it for the stage until the next frame. An app that
//   answered sooner (the focus left the field) had the keys closed before a finger was known here: the window grew and
//   moved under that finger, a tap on a search result was lost and a swipe on it counted as a tap (atoll-os/priel#57);
// - a finger that comes down while the close still waits for the one before it holds that close too (_holdAgain);
// - the GLib sources' names say Atoll, and one comment names VibeOS's Settings in words (settings-launch.sh).

// A text field that a tap gives focus opens the keyboard, as a phone's does. GTK asks for the keyboard itself when its
// own text widget is tapped (gtk_im_context_activate_osk), but a WebKit page's fields never ask (a site's password box
// stayed without keys), and neither does a field an app focuses in answer to a tap elsewhere (the browser's address bar
// opened by its pill): their text input is enabled without show_input_panel, so mutter keeps the keyboard closed.
//
// So: a finger comes down while no client text field (_field) has the input focus; within FOCUS_WAIT_MS of it
// lifting, one does → the keyboard opens, on that window's monitor. The input method's focus is polled for that
// short while only (there is no signal for it): nothing runs between touches. A field that keeps the focus across the tap (a key on the
// keyboard, the send button) opens nothing, and the focus leaving the field closes the keyboard as before (the input
// method's own focus-out).
//
// That close waits for the finger, though. The shell closes the keyboard the moment the field loses the focus, and the
// window it had shrunk grows back at once. GTK moves the focus on a button's PRESS (focus-on-click), so a dialog's
// Cancel or Rename touched while the keyboard was up moved down the screen before the finger lifted: the release
// missed the button and the dialog stayed, re-centred lower, as if it had opened again (the phone name in VibeOS's Settings,
// 2026-11-12). On Android a button takes no focus in touch mode and the keyboard goes once the tap is done. So while a
// finger is down, Keyboard.close only marks the keyboard to close; the last finger lifting closes it, unless a field
// took the focus meanwhile (open).
//
// A terminal's field (VTE's: Console) has the input focus all the while its window has, and VTE never asks for the
// keyboard either: once put away, the keyboard did not come back. The same for a page's field that has the focus
// already (a sign-in page's password box focused by the page itself, or the one whose keys were swiped away). On
// Android a tap on it brings them up. So a tap (one finger, not moved past the touch slop, lifted before a long
// press) in the focused window, after which the input focus is still that field's (a terminal; a page's field, when
// the tap was on the line of its caret), opens it. A tap that moved the focus elsewhere (a header bar's button) does
// not.
//
// And a window over its whole screen is no popover. The shell takes every skip-taskbar window for one and, with the
// keyboard up, moves popovers up until their bottom clears it: the launcher (full screen, skip-taskbar) went up by the
// keyboard's height, its drawer's search field under the status bar, and the next tap hit an app (2026-11-13).
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';

import * as KeyboardUI from 'resource:///org/gnome/shell/ui/keyboard.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const FOCUS_WAIT_MS = 800;      // a page's field: the tap goes to WebKit's web process and the focus comes back
const POLL_MS = 40;
const CLOSE_AFTER_LIFT_MS = 60; // the app has the lift (and its button its click) before its window grows back
const CLOSE_HELD_MAX_MS = 2000; // a lift that never came (a grab took the touch) cannot keep the keyboard up
const TAP_SLOP = 8;             // px of the stage (dp): Android's touch slop
const TAP_MAX_MS = 500;         // a long press is no tap
const TERMINAL_WAIT_MS = 120;   // a focused field tapped: the app has the tap (and a button it hit, the focus) first
const CARET_WAIT_MS = 200;      // a new focus says where its caret is a moment later, or never
const CARET_SETTLE_MS = 80;     // and GTK first where it was the last time, before the layout
const FIELD_REACH = 28;         // px of the stage (dp): how far from the caret's line a tap still meets its field

// the one running, for gestureTookTouches ()
let current = null;

// A gesture took the fingers that are down (the swipe home): the stage never sees a touch end once a gesture has the
// touch, so their lift would not come and the keyboard's close would wait out CLOSE_HELD_MAX_MS. They are counted
// gone, and a close from now on is not held.
export function gestureTookTouches() {
    current?._gestureTook();
}

export class TouchFocusKeyboard {
    constructor() {
        current = this;
        this._hadField = true;
        this._pollId = 0;
        this._touches = 0;
        this._tap = null;
        this._closeId = 0;
        this._heldUntil = 0;
        this._heldForFocus = false;
        this._caret = null;
        this._swipe = null;
        this._holdClose();
        this._noFullScreenPopovers();
        this._arrived = new Set();
        global.stage.connectObject('captured-event', (_stage, event) => this._onEvent(event), this);
        // right after mutter's own filter, which gives the event to the app: no answer of the app comes in between
        this._filterId = Clutter.Event.add_filter(null, event => this._onArrival(event));
        // the focused field's caret, in the stage (a rect of NaNs is no caret)
        Main.inputMethod.connectObject('cursor-location-changed', (_im, rect) => {
            const y = rect.get_y(), height = rect.get_height();
            if (Number.isFinite(y) && Number.isFinite(height))
                this._caret = {focus: Main.inputMethod.currentFocus, window: global.display.focus_window, y, height};
        }, this);
    }

    // the caret of what has the focus now. Every app's focus is the same object to mutter, so the window counts too
    _caretNow() {
        const caret = this._caret;
        return caret && caret.focus === Main.inputMethod.currentFocus && caret.window === global.display.focus_window
            ? caret : null;
    }

    // the input method's focus, if somebody can be in a text field there
    _field() {
        const {currentFocus, content_hints: hints, content_purpose: purpose} = Main.inputMethod;
        if (currentFocus === null || (hints & Clutter.InputContentHintFlags.INHIBIT_OSK) !== 0)
            return null;
        const caret = this._caretNow();
        if (caret && !(caret.height > 0) && purpose !== Clutter.InputContentPurpose.TERMINAL)
            return null;
        return currentFocus;
    }

    // Keyboard.close and open, wrapped while the extension runs (the keyboard is made again whenever the OSK setting
    // changes, so the class, not the instance)
    _holdClose() {
        const proto = KeyboardUI.Keyboard?.prototype;
        if (!proto?.close || !proto?.open)
            return;
        const close = proto.close;
        const open = proto.open;
        const self = this;
        proto.close = function (...args) {
            if (self._touches > 0) {
                // a close for another reason than the focus (the hide key) stands, also with one for the focus after it
                self._heldForFocus = self._field() === null &&
                    (!this.__vibeosCloseHeld || self._heldForFocus);
                this.__vibeosCloseHeld = true;
                self._heldUntil = GLib.get_monotonic_time() + CLOSE_HELD_MAX_MS * 1000;
                self._closeLater(CLOSE_HELD_MAX_MS);
                return undefined;
            }
            this.__vibeosCloseHeld = false;
            return close.apply(this, args);
        };
        proto.open = function (...args) {
            this.__vibeosCloseHeld = false;
            return open.apply(this, args);
        };
        this._unholdClose = () => {
            proto.close = close;
            proto.open = open;
        };
        this._closeHeld = () => {
            const keyboard = Main.keyboard._keyboard;
            if (keyboard?.__vibeosCloseHeld) {
                keyboard.__vibeosCloseHeld = false;
                if (this._heldForFocus && this._field() !== null)
                    return;
                close.call(keyboard);
            }
        };
    }

    // Keyboard._animatePopovers, wrapped: windows over their whole monitor leave the keyboard's popovers first (moved
    // back if they were moved). Its handler for a new popover was bound when the keyboard was made, so the check is
    // made where the popovers are moved, which the keyboard looks up on every call.
    _noFullScreenPopovers() {
        const proto = KeyboardUI.Keyboard?.prototype;
        if (!proto?._animatePopovers || !proto?._onFocusPopoverRemoved)
            return;
        const animatePopovers = proto._animatePopovers;
        proto._animatePopovers = function (...args) {
            for (const win of [...(this._focusPopovers ?? [])]) {
                const rect = win.get_frame_rect();
                const monitor = global.display.get_monitor_geometry(win.get_monitor());
                if (win.is_fullscreen() || (rect.width >= monitor.width && rect.height >= monitor.height))
                    this._onFocusPopoverRemoved(null, win);
            }
            return animatePopovers.apply(this, args);
        };
        this._unwrapPopovers = () => {
            proto._animatePopovers = animatePopovers;
        };
    }

    // The keyboard is made again whenever the OSK setting changes and its gesture's handlers are bound then, so the
    // gesture of the one there is watched, from the first finger that comes down
    _watchSwipe() {
        const swipe = Main.keyboard._keyboard?._panGesture ?? null;
        if (swipe === this._swipe)
            return;
        this._swipe?.disconnectObject(this);
        this._swipe = swipe;
        swipe?.connectObject('recognize', () => this._gestureTook(), this);
    }

    _gestureTook() {
        this._touches = 0;
        if (this._closeId)
            GLib.source_remove(this._closeId);
        this._closeId = 0;
        // a close held for those fingers waits no longer (the keyboard's own swipe down takes them too)
        if (Main.keyboard._keyboard?.__vibeosCloseHeld)
            this._closeLater(0);
    }

    _closeLater(ms) {
        if (!this._closeHeld)
            return;
        if (this._closeId)
            GLib.source_remove(this._closeId);
        this._closeId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._closeId = 0;
            this._touches = 0;
            this._closeHeld();
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(this._closeId, '[Atoll] keyboard close after the lift');
    }

    // the next finger is down before the close for the last one came: it waits for that one too, but no longer than the
    // first would have made it
    _holdAgain() {
        if (this._closeId && Main.keyboard._keyboard?.__vibeosCloseHeld)
            this._closeLater(Math.max(0, Math.round((this._heldUntil - GLib.get_monotonic_time()) / 1000)));
    }

    // The stage has the touch with the next frame, the app has it now. Only the finger that comes down is taken here: its
    // lift stays the stage's, which does not see it once a gesture has the touch, and with a grab (a dialog of the shell)
    // no app gets the touch and the stage may not see either of the two.
    // A grab that came between the filter and the frame kept the finger from the stage: it is counted gone here.
    _onArrival(event) {
        const type = event.type();
        const grabbed = !!global.stage.get_grab_actor();
        if (type === Clutter.EventType.TOUCH_BEGIN && !grabbed) {
            this._arrived.add(event.get_event_sequence().get_slot());
            this._onDown(event);
        } else if ((type === Clutter.EventType.TOUCH_END || type === Clutter.EventType.TOUCH_CANCEL) && grabbed &&
            this._arrived.delete(event.get_event_sequence().get_slot())) {
            this._tap = null;
            this._lifted();
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _onDown(event) {
        // a finger alone may tap, and not on the keyboard: its hide chevron puts it away on the lift, the window
        // grows back under the spot, and the terminal check found the tap on the terminal and opened the
        // keyboard again (owner, 11-21)
        const [x, y] = event.get_coords();
        const actor = global.stage.get_event_actor(event);
        const onKeys = !!actor && Main.layoutManager.keyboardBox.contains(actor);
        this._tap = this._touches === 0 && !onKeys
            ? {x, y, time: event.get_time(), focus: this._field()} : null;
        this._touches++;
        this._holdAgain();
        this._watchSwipe();
        this._stop();
        if (Main.inputMethod.currentFocus === null)
            this._caret = null;
        this._hadField = this._field() !== null;
    }

    _lifted() {
        this._touches = Math.max(0, this._touches - 1);
        if (this._touches === 0 && Main.keyboard._keyboard?.__vibeosCloseHeld)
            this._closeLater(CLOSE_AFTER_LIFT_MS);
    }

    _onEvent(event) {
        const type = event.type();
        if (type === Clutter.EventType.TOUCH_BEGIN) {
            if (!this._arrived.delete(event.get_event_sequence().get_slot()))
                this._onDown(event);
        } else if (type === Clutter.EventType.TOUCH_UPDATE) {
            if (this._tap && this._moved(this._tap, event))
                this._tap = null;
        } else if (type === Clutter.EventType.TOUCH_END || type === Clutter.EventType.TOUCH_CANCEL) {
            this._lifted();
            const tap = this._tap;
            this._tap = null;
            if (type === Clutter.EventType.TOUCH_END) {
                const tapped = tap && !this._moved(tap, event) && event.get_time() - tap.time < TAP_MAX_MS;
                this._watch(tapped ? tap : null);
            }
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _moved(tap, event) {
        const [x, y] = event.get_coords();
        return Math.hypot(x - tap.x, y - tap.y) > TAP_SLOP;
    }

    // the tap was on the focused window and its field, still focused: a terminal's (which never asks for the keyboard),
    // or a field a tap on its own line meets with the keyboard put away (a page's, which keeps its focus when the
    // keys are swiped down, or takes it by itself as a sign-in page does for its password box: the tap lands on a field
    // that has the focus already, so no focus comes and nothing opened the keys, 2026-12-14). Android's tap on the
    // focused field brings them back. A tap that took the focus elsewhere (a button, the box's own "show password")
    // ends the field's focus, and so is no tap on it; a key a page leaves the field's focus alone for (a send button)
    // is told by the caret: only a tap on the line of the field's own caret (a line of the field above and below it
    // too) counts.
    _onFocusedField(tap) {
        if (Main.inputMethod.currentFocus !== tap.focus)
            return false;
        const rect = global.display.focus_window?.get_frame_rect();
        if (!rect || tap.x < rect.x || tap.x >= rect.x + rect.width || tap.y < rect.y || tap.y >= rect.y + rect.height)
            return false;
        if (Main.inputMethod.content_purpose === Clutter.InputContentPurpose.TERMINAL)
            return true;
        const caret = this._caretNow();
        if (!caret)
            return true;
        return tap.y >= caret.y - FIELD_REACH && tap.y < caret.y + caret.height + FIELD_REACH;
    }

    _watch(tap = null) {
        this._stop();
        const start = GLib.get_monotonic_time();
        const end = start + FOCUS_WAIT_MS * 1000;
        // a tap with a field focused already: on it, with the keys put away?
        let held = tap?.focus ? tap : null;
        let since = 0;
        this._pollId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, POLL_MS, () => {
            const now = GLib.get_monotonic_time();
            if (this._field() === null) {
                // the focus left a field: it may come back to another one
                this._hadField = false;
                held = null;
                since = 0;
                if (Main.inputMethod.currentFocus === null)
                    this._caret = null;
            } else if (!this._hadField) {
                since ||= now;
                if (now - since >= (this._caretNow() ? CARET_SETTLE_MS : CARET_WAIT_MS) * 1000) {
                    this._pollId = 0;
                    this._open();
                    return GLib.SOURCE_REMOVE;
                }
            } else if (held && now - start >= TERMINAL_WAIT_MS * 1000) {
                const terminal = this._onFocusedField(held);
                held = null;
                if (terminal) {
                    this._pollId = 0;
                    this._open();
                    return GLib.SOURCE_REMOVE;
                }
            }
            if (now < end || since)
                return GLib.SOURCE_CONTINUE;
            this._pollId = 0;
            return GLib.SOURCE_REMOVE;
        });
        GLib.Source.set_name_by_id(this._pollId, '[Atoll] touch focus keyboard');
    }

    _open() {
        if (Main.sessionMode.isLocked || Main.keyboard.visible)
            return;
        const win = global.display.focus_window;
        Main.keyboard.open(win ? win.get_monitor() : Main.layoutManager.primaryIndex);
    }

    _stop() {
        if (this._pollId)
            GLib.source_remove(this._pollId);
        this._pollId = 0;
    }

    destroy() {
        if (current === this)
            current = null;
        this._stop();
        Clutter.Event.remove_filter(this._filterId);
        global.stage.disconnectObject(this);
        this._swipe?.disconnectObject(this);
        this._swipe = null;
        Main.inputMethod.disconnectObject(this);
        if (this._closeId)
            GLib.source_remove(this._closeId);
        this._closeId = 0;
        this._closeHeld?.();
        this._unholdClose?.();
        this._unwrapPopovers?.();
    }
}
