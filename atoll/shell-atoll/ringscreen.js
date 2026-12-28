// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
//
// The screen stays on while a call rings in or an alarm or a timer sounds, away from the ear.
//
// On the lock screen gsd-power lights the panel for 15 s after a WakeUpScreen and turns it off again, whatever goes on,
// and when its idle watch comes, 30 s after the last touch. An idle inhibitor, which GNOME Calls holds, does not help:
// gsd-power leaves it out of account while the lock screen is up (idle_configure() in gsd-power-manager.c). But a
// WakeUpScreen within the 15 s starts them again, and keeps the idle watch from turning the panel off. So this part asks
// every AGAIN_MS while it rings, and at once when the panel goes off all the same; wakescreen.js, which gets the same
// signal, looks after a panel that gsd-power wrongly counts as on. When the ringing ends nothing more is asked, and the
// panel goes off as ever.
//
// Not when the user turned it off, with the power key: a panel that goes off less than USER_MS after a key or a touch
// stays dark until the next ringing. That key has to come BEGIN_MS after the ringing began, or it was no answer to it:
// the owner turned the screen of the 6T off less than two seconds before an alarm (2026-12-28 09:13:01), the panel went
// off as it rang, and stayed dark. BEGIN_MS is chosen, not measured: nobody reacts faster, and the key's release counts
// as well. At the ear, and in a pocket, proximity.js keeps it dark: it is handed the same
// sources.
//
// What rings:
// - a call: ModemManager's state "ringing in", or GNOME Calls' own "incoming", which also has calls over the Internet. A
//   second call that waits during another one does not count, the phone is in use;
// - an alarm or a timer: its sound, by its role (rolevolumes.js). GNOME Clocks says nothing on the bus but a sleep
//   inhibitor at logind in the user's language; the role is any app's, and ends with the sound. A sound file that is
//   played again and again leaves a gap of some 20 ms each time (feedbackd's, measured with PipeWire and WirePlumber), so
//   the sound has ended only after SOUND_END_MS without one. A call's state has no gaps and counts at once.
//
// A call that begins to ring lights the screen again, whatever the user did to the ringing before. A sound does so only
// when nothing rang: it may be the ringtone of a call whose screen the user has just turned off.
import {CALLS, CALLS_CALL, CALLS_PATH} from './callpause.js';
import {MM, ModemCalls} from './proximity.js';
import {timeout} from './powerkey.js';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const AGAIN_MS = 10 * 1000;
export const USER_MS = 2 * 1000;
export const BEGIN_MS = 300;
export const SOUND_END_MS = 1000;

const MM_RINGING_IN = 3;
const CALLS_INCOMING = 5;

export const incomingCalls = (system = Gio.DBus.system, session = Gio.DBus.session) => [
    new ModemCalls(system, MM, {states: [MM_RINGING_IN]}),
    new ModemCalls(session, CALLS, {states: [CALLS_INCOMING], path: CALLS_PATH, iface: CALLS_CALL}),
];

export class RingScreen {
    // calls     [{active, onChanged(callback) => disconnect}]: a call rings in while one of them is active
    // sound     the same for the sound of an alarm, a timer or the ringtone; it may have gaps
    // panel     a DisplayPanel, destroyed with this part
    // wake      () => the lock screen asks for the panel; nothing while there is no lock screen
    // atEar     () => the screen is dark because the phone is at the ear
    // onAway    (callback) => disconnect: callback when that is over
    // idleMs    () => ms since the last touch or key
    // now, later   as PowerKeyWake's
    constructor({calls, sound, panel, wake, atEar = () => false, onAway = () => () => {}, idleMs,
        now = () => GLib.get_monotonic_time() / 1000, later = timeout}) {
        this._calls = calls;
        this._sound = sound;
        this._panel = panel;
        this._wake = wake;
        this._atEar = atEar;
        this._idleMs = idleMs;
        this._now = now;
        this._later = later;
        this._beganAt = 0;
        this._calling = false;
        this._sounding = false;         // also in a gap
        this._cancelSoundEnd = null;
        this._ringing = false;
        this._left = false;             // the user turned the screen off during this ringing
        this._cancel = null;
        this._undo = [
            ...[...calls, sound].map(s => s.onChanged(() => this._sync())),
            panel.onChanged(() => this._panelChanged()),
            onAway(() => {
                if (this._ringing)
                    this._ask();
            }),
        ];
        this._sync();
    }

    _sync() {
        if (this._sound.active) {
            this._cancelSoundEnd?.();
            this._cancelSoundEnd = null;
            this._sounding = true;
        } else if (this._sounding) {
            this._cancelSoundEnd ??= this._later(SOUND_END_MS, () => {
                this._cancelSoundEnd = null;
                this._sounding = false;
                this._sync();
            });
        }
        const calling = this._calls.some(c => c.active);
        const ringing = calling || this._sounding;
        const begins = (calling && !this._calling) || (ringing && !this._ringing);
        this._calling = calling;
        this._ringing = ringing;
        if (begins) {
            this._left = false;
            this._beganAt = this._now();
            this._ask();
        } else if (!ringing) {
            this._cancel?.();
            this._cancel = null;
        }
    }

    _ask() {
        this._cancel?.();
        this._cancel = this._later(AGAIN_MS, () => this._ask());
        if (!this._left && !this._atEar())
            this._wake();
    }

    _panelChanged() {
        if (!this._ringing || this._left || !this._panel.isOff() || this._atEar())
            return;
        const idle = this._idleMs();
        if (idle < USER_MS && this._now() - idle >= this._beganAt + BEGIN_MS) {
            this._left = true;
            console.log('Atoll: ringing: the screen was turned off by hand, it stays dark');
            return;
        }
        this._ask();
    }

    destroy() {
        this._cancel?.();
        this._cancel = null;
        this._cancelSoundEnd?.();
        this._cancelSoundEnd = null;
        this._undo.forEach(undo => undo());
        this._undo = [];
        this._panel.destroy?.();
    }
}
