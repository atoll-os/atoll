// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
//
// wakescreen.sh's test: shell-atoll/wakescreen.js on gjs alone, with stand-ins for the shield, the panel, gsd-power
// and the clock. gsd-power is modelled after gsd-power-manager.c (51.0): WakeUpScreen lights the panel for 15 s only
// while its state is "blank", a touch makes it "normal", its idle watch makes it "blank" 30 s after the last one.
//   A  the panel turned off behind gsd-power's back: a notification lights it, for 15 s
//   B  gsd-power turned it off itself: it lights it alone, this part does nothing
//   C  several signals for one notification: one check; another one while it is lit: 15 s from then
//   D  touched while lit: this part does not turn it off
//   E  unlocked while lit: it stays on
//   F  gsd-power's idle watch turns it off a moment after it came on: lit again, for gsd-power's 15 s; after a while: not
//   G  at the ear: not lit, and gsd-power is not asked; away again: as ever. To the ear before the check: not lit
//   H  the power key asks: left to powerkey.js
//   I  the signal with the panel on (the unlock's): nothing; the panel on before the check: nothing is left over
//   J  destroy(): nothing more happens, the shield is as before
import {WAKE_CHECK_MS} from '../shell-atoll/powerkey.js';
import {LIT_MS, WakeScreen} from '../shell-atoll/wakescreen.js';

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`TEST ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
    if (!ok)
        failures++;
}

class Shield {
    active = true;
    _handlers = new Map();
    _next = 1;
    connect(name, callback) {
        this._handlers.set(this._next, {name, callback});
        return this._next++;
    }
    disconnect(id) {
        this._handlers.delete(id);
    }
    emit(name) {
        for (const h of [...this._handlers.values()].filter(x => x.name === name))
            h.callback();
    }
    _wakeUpScreen() {
        if (this.active)
            this.emit('wake-up-screen');
    }
}

function rig() {
    let clock = 0, timers = [];
    const t = {ear: false, key: false, asked: 0, directly: 0, blanked: 0, gsd: 'blank', used: null, on: false, changed: []};
    const later = (ms, callback) => {
        const timer = {at: clock + ms, callback};
        timers.push(timer);
        return () => (timers = timers.filter(x => x !== timer));
    };
    // everything due within ms, in its order
    t.pass = ms => {
        const end = clock + ms;
        for (;;) {
            const next = timers.filter(x => x.at <= end).sort((a, b) => a.at - b.at)[0];
            if (!next)
                break;
            clock = next.at;
            timers = timers.filter(x => x !== next);
            next.callback();
        }
        clock = end;
    };
    t.timers = () => timers.length;
    const set = on => {
        if (t.on === on)
            return;
        t.on = on;
        t.changed.forEach(c => c());
    };
    let idle = null, unidle = null;
    t.touch = () => {
        idle?.();
        unidle?.();
        unidle = null;
        idle = later(30000, () => {
            t.gsd = 'blank';
            set(false);
        });
        if (t.gsd === 'blank') {
            t.gsd = 'normal';
            set(true);
        }
        const {used} = t;
        t.used = null;
        used?.();
    };
    const shield = t.shield = new Shield();
    shield.connect('wake-up-screen', () => {
        t.asked++;
        if (!unidle && t.gsd !== 'blank')
            return;
        unidle?.();
        t.gsd = 'normal';
        later(5, () => set(true));
        unidle = later(15000, () => {
            unidle = null;
            t.gsd = 'blank';
            set(false);
        });
    });
    // the power key on the lit lock screen: a touch for gsd-power, and the shell turns the panel off
    t.darken = () => {
        t.touch();
        set(false);
    };
    t.part = new WakeScreen({
        shield,
        panel: {
            isOff: () => !t.on,
            turnOn: () => {
                t.directly++;
                set(true);
            },
            onChanged: callback => {
                t.changed.push(callback);
                return () => (t.changed = t.changed.filter(c => c !== callback));
            },
            destroy: () => (t.panelGone = true),
        },
        blank: () => {
            t.blanked++;
            set(false);
        },
        atEar: () => t.ear,
        byKey: () => t.key,
        onceUsed: callback => {
            t.used = callback;
            return () => (t.used = null);
        },
        now: () => clock,
        later,
    });
    t.note = () => shield._wakeUpScreen();
    return t;
}

let t = rig();
t.darken();
t.pass(3000);
t.note();
t.pass(WAKE_CHECK_MS + 50);
check('A: dark behind gsd-power\'s back, a notification lights it', t.on && t.directly === 1);
t.pass(LIT_MS - 200);
check('A: still lit after almost 15 s', t.on);
t.pass(200);
check('A: dark again after 15 s', !t.on && t.blanked === 1);
t.pass(2000);
t.note();
t.pass(1000);
check('A: the next one lights it again', t.on);

t = rig();
t.darken();
t.pass(31000);
t.note();
t.pass(1000);
check('B: gsd-power is blank: it lights the panel, this part does not', t.on && t.directly === 0);
t.pass(15000);
check('B: and turns it off', !t.on && t.blanked === 0);

t = rig();
t.darken();
t.pass(1000);
t.note();
t.pass(WAKE_CHECK_MS - 100);
t.note();
t.note();
t.pass(200);
check('C: three signals, lit once, in time', t.on && t.directly === 1);
t.pass(10000);
t.note();
t.pass(LIT_MS - 1000);
check('C: another notification while lit: 15 s from then', t.on);
t.pass(1100);
check('C: then dark', !t.on);

t = rig();
t.darken();
t.pass(3000);
t.note();
t.pass(5000);
t.touch();
t.pass(LIT_MS + 5000);
check('D: touched: this part does not turn it off', t.on && t.blanked === 0);
t.pass(10100);
check('D: gsd-power does, 30 s after the touch', !t.on && t.blanked === 0);

t = rig();
t.darken();
t.pass(3000);
t.note();
t.pass(5000);
t.shield.active = false;
t.pass(LIT_MS);
check('E: unlocked while lit: it stays on', t.on && t.blanked === 0);

t = rig();
t.darken();
t.pass(27000);
t.note();
t.pass(2900);
check('F: lit a moment before gsd-power\'s idle watch', t.on && t.directly === 1);
t.pass(200 + WAKE_CHECK_MS);
check('F: the idle watch took it off: lit again, by gsd-power', t.on && t.directly === 1 && t.asked === 2,
    `on ${t.on} directly ${t.directly} asked ${t.asked}`);
t.pass(15000);
check('F: and dark after its 15 s', !t.on);
t = rig();
t.darken();
t.pass(18000);
t.note();
t.pass(13000);
check('F: off after eleven seconds: left dark', !t.on && t.asked === 1, `on ${t.on} asked ${t.asked}`);

t = rig();
t.darken();
t.pass(31000);
t.ear = true;
t.note();
t.pass(2000);
check('G: at the ear: dark, gsd-power not asked', !t.on && t.asked === 0 && t.directly === 0);
t.ear = false;
t.note();
t.pass(2000);
check('G: away from the ear: lit', t.on && t.asked === 1);
t = rig();
t.darken();
t.pass(3000);
t.note();
t.ear = true;
t.pass(2000);
check('G: to the ear before the check: dark', !t.on && t.directly === 0);

t = rig();
t.darken();
t.pass(3000);
t.key = true;
t.note();
t.key = false;
const before = t.timers();
t.pass(2000);
check('H: the power key asks: left to powerkey.js', t.directly === 0 && t.asked === 1 && t.timers() === before);

t = rig();
t.touch();
t.note();
t.pass(2000);
check('I: the signal with the panel on: nothing', t.on && t.directly === 0 && t.blanked === 0);
t.darken();
t.note();
t.pass(100);
t.part._panel.turnOn();
t.darken();
t.pass(2000);
check('I: on and off again before the check: the user\'s, left dark', !t.on && t.directly === 1, `${t.directly}`);

t = rig();
t.darken();
t.pass(3000);
t.note();
t.pass(1000);
t.part.destroy();
t.pass(20000);
check('J: destroy() while lit: not turned off any more', t.on && t.blanked === 0 && t.panelGone);
check('J: the shield has its own emit() again', !Object.hasOwn(t.shield, 'emit') && t.shield._handlers.size === 1);

console.log(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`);
if (failures > 0)
    throw new Error(`${failures} failed`);
