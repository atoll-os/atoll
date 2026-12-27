// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
//
// A notification, a call or an alarm lights the lock screen also when the shell turned the panel off itself.
//
// The lock screen asks for the panel with the wake-up-screen signal, WakeUpScreen on D-Bus, and gsd-power turns it on for
// 15 s. It does so only while its own state is "blank". The power key on the lit lock screen of a phone that is held
// awake (stayawaketoggle.js blankPanel()) turns the panel off behind its back, and gsd-power counts the screen as on
// until its idle watch comes, 30 s after the last touch. A notification in between left the phone dark (the Xiaomi on
// its charger, 2026-12-27: about every second one). powerkey.js has the same check for its own key; this is the one for
// everything else that asks. A call comes this way too: GNOME Calls does not ask for the screen itself, its
// notification and its window over the lock screen do.
//
// So WAKE_CHECK_MS after the signal, a panel that is still off is turned on directly. gsd-power does not know of that
// either and would not turn it off again, or at the wrong time:
// - LIT_MS later the panel goes off again, as gsd-power's 15 s. A touch or a key ends that: from then on the screen is
//   the user's, and gsd-power counts from it. Unlocked meanwhile, it stays on;
// - its idle watch may turn the panel off a second after it came on. Lit for less than SHORT_MS, the panel is asked for
//   again: gsd-power is "blank" by then and does its own 15 s.
//
// At the ear the signal is not passed on at all: gsd-power would light the screen of a phone that proximity.js keeps
// dark. Away from the ear proximity.js turns it on, with the notification on it.
//
// Do Not Disturb needs nothing here: the lock screen does not ask then.
//
// The screen is off but not locked yet (the lock delay, "Automatic Screen Lock Delay"): _wakeUpScreen() is GNOME's answer
// to a user who is back, and lifts the shield. A notification does so in GNOME as well, and the phone lies open with
// nobody there. So a notification, and what else of Atoll's asks (wakeLocked()), locks first, as the shell does itself for a
// call's window (_syncOverlayWindows()). The power key (wakeForUser()) and the end of a suspend do not: the user is
// there. Where the lock is
// turned off in Settings the shield is lifted as ever.
import {WAKE_CHECK_MS, timeout} from './powerkey.js';
import GLib from 'gi://GLib';

export const LIT_MS = 15 * 1000;
export const SHORT_MS = 8 * 1000;

const HIDING = 3;           // MessageTray.State, the shield's _lockScreenState while it is being lifted

// A screen that is off and not locked yet is locked, where Settings have the lock on
export function lockFirst(shield) {
    if (!shield.active || shield.locked || shield._lockScreenState === HIDING ||
        !shield._settings.get_boolean('lock-enabled') || shield._lockSettings.get_boolean('disable-lock-screen'))
        return;
    console.log('Atoll: wake screen: off and not locked yet; locking before it is lit');
    shield.lock(false);
}

// Lights the lock screen for something that is not the user: a call, an alarm, a warning. For every part that asks;
// nothing while the screen is in use. SHIELD is Main.screenShield
export function wakeLocked(shield) {
    lockFirst(shield);
    shield._wakeUpScreen();
}

// Lights it for the user, who gets back in without the PIN while it is not locked yet
export function wakeForUser(shield) {
    if (shield.active && !shield.locked)
        shield._onUserBecameActive();       // locks if the delay is over
    if (shield.locked)
        shield._wakeUpScreen();
}

export class WakeScreen {
    // shield    Main.screenShield: its signals wake-up-screen and active-changed, active, _dialog, and
    //           what wakeLocked() needs
    // panel     a DisplayPanel, destroyed with this part
    // blank     () => turns the panel off
    // atEar     () => the screen is dark because the phone is at the ear
    // byKey     () => it is the power key that asks: powerkey.js looks after the panel itself, and the user is there
    // onceUsed  (callback) => cancel: callback at the next touch or key
    // now, later   as PowerKeyWake's
    constructor({shield, panel, blank, atEar = () => false, byKey = () => false, onceUsed,
        now = () => GLib.get_monotonic_time() / 1000, later = timeout}) {
        this._shield = shield;
        this._panel = panel;
        this._blank = blank;
        this._atEar = atEar;
        this._byKey = byKey;
        this._onceUsed = onceUsed;
        this._now = now;
        this._later = later;
        this._cancelCheck = null;
        this._lit = null;           // {at, cancelOff, cancelUsed} while the panel is on because of this part
        this._unwatch = panel.onChanged(() => this._panelChanged());
        const {emit} = shield;
        shield.emit = function (name, ...args) {
            if (name === 'wake-up-screen' && atEar()) {
                console.log('Atoll: wake screen: at the ear, the screen stays dark');
                return undefined;
            }
            return emit.call(this, name, ...args);
        };
        this._id = shield.connect('wake-up-screen', () => this._asked());
        this._dialog = null;
        this._activeId = shield.connect('active-changed', () => this._watchDialog());
        this._watchDialog();
    }

    // The lock screen's dialog, a new one after each unlock, asks the shield for each notification
    _watchDialog() {
        this._leaveDialog();
        if (!this._shield.active)
            this._forget();             // unlocked: the screen is the user's
        if (!this._shield.active || !this._shield._dialog)
            return;
        const dialog = this._dialog = this._shield._dialog;
        const {emit} = dialog;
        dialog.emit = (name, ...args) => {
            if (name === 'wake-up-screen')
                lockFirst(this._shield);
            return emit.call(dialog, name, ...args);
        };
    }

    _leaveDialog() {
        if (this._dialog)
            delete this._dialog.emit;
        this._dialog = null;
    }

    _asked() {
        if (this._byKey())
            return;
        if (this._lit) {
            // one more while it is lit: its time starts again
            this._lit.cancelOff();
            this._lit.cancelOff = this._later(LIT_MS, () => this._timeUp());
            return;
        }
        // several signals come for one notification: the first one counts
        if (this._cancelCheck || !this._panel.isOff())
            return;
        this._cancelCheck = this._later(WAKE_CHECK_MS, () => {
            this._cancelCheck = null;
            if (!this._panel.isOff() || this._atEar())
                return;
            console.log('Atoll: wake screen: the panel stayed off after WakeUpScreen; turning it on');
            this._lit = {
                at: this._now(),
                cancelOff: this._later(LIT_MS, () => this._timeUp()),
                cancelUsed: this._onceUsed(() => this._forget()),
            };
            this._panel.turnOn();
        });
    }

    _timeUp() {
        this._forget();
        if (this._shield.active && !this._panel.isOff())
            this._blank();
    }

    _panelChanged() {
        if (!this._panel.isOff()) {
            this._cancelCheck?.();
            this._cancelCheck = null;
            return;
        }
        if (!this._lit)
            return;
        const ms = this._now() - this._lit.at;
        this._forget();
        if (ms < SHORT_MS && !this._atEar()) {
            console.log(`Atoll: wake screen: off again after ${Math.round(ms)} ms; asking once more`);
            wakeLocked(this._shield);
        }
    }

    _forget() {
        this._lit?.cancelOff();
        this._lit?.cancelUsed();
        this._lit = null;
    }

    destroy() {
        this._cancelCheck?.();
        this._cancelCheck = null;
        this._forget();
        this._unwatch();
        this._shield.disconnect(this._id);
        delete this._shield.emit;
        this._shield.disconnect(this._activeId);
        this._leaveDialog();
        this._panel.destroy?.();
    }
}
