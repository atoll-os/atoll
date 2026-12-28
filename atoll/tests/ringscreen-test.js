// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
//
// ringscreen.sh's test: shell-atoll/ringscreen.js with wakescreen.js on gjs alone, with stand-ins for the shield, the
// panel, gsd-power and the clock. gsd-power is modelled after gsd-power-manager.c (51.0): WakeUpScreen lights the panel
// for 15 s only while its state is "blank", one more within them starts them again, meanwhile its idle watch (30 s after
// the last touch) turns nothing off, and the panel turned off by somebody else it counts as on.
//   A  a minute of ringing on the dark phone: lit all the time, and dark 15 s after its end at the latest
//   B  the panel turned off behind gsd-power's back before: lit within a second, on but for a moment, dark afterwards
//   C  it rings while the screen is on: gsd-power's idle watch takes it off for a moment only
//   D  turned off by hand while it rings: it stays dark, and the next ringing lights it
//   K  the power key just before it rings, the panel off before, as and after it begins, and let go only then: lit; the
//      power key after that turns it off
//   E  at the ear: dark, nobody asked; away again: lit
//   F  two sources, one after the other and at once: until the last one ends
//   H  a sound with gaps of 20 ms, as a file played again and again: turned off by hand it stays dark through them; after
//      the real end the next sound lights it
//   I  a call that begins lights it at once: right after another one that was turned off by hand, and during an alarm
//      that was; its ringtone, and the same call told of by a second source, do not
//   G  destroy() while it rings: dark as ever, nothing left over
import {WakeScreen} from '../shell-atoll/wakescreen.js';
import {RingScreen} from '../shell-atoll/ringscreen.js';

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`TEST ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
    if (!ok)
        failures++;
}

class Source {
    active = false;
    handlers = new Set();
    onChanged(callback) {
        this.handlers.add(callback);
        return () => this.handlers.delete(callback);
    }
    set(active) {
        this.active = active;
        this.handlers.forEach(h => h());
    }
}

function rig() {
    let clock = 0, timers = [], used = -Infinity, idle = null, unidle = null, before = null, gsd = 'blank';
    const away = new Set();
    const t = {on: false, ear: false, away: () => {
        t.ear = false;
        away.forEach(c => c());
    }, asked: 0, woken: 0, dark: 0, changed: new Set(), call: new Source(), internet: new Source(),
        sound: new Source()};
    const later = (ms, callback) => {
        const timer = {at: clock + ms, callback};
        timers.push(timer);
        return () => (timers = timers.filter(x => x !== timer));
    };
    // everything due within ms, in its order; t.dark is how long the panel was off
    t.pass = ms => {
        const end = clock + ms;
        t.dark = 0;
        const go = to => {
            if (!t.on)
                t.dark += to - clock;
            clock = to;
        };
        for (;;) {
            const next = timers.filter(x => x.at <= end).sort((a, b) => a.at - b.at)[0];
            if (!next)
                break;
            go(next.at);
            timers = timers.filter(x => x !== next);
            next.callback();
        }
        go(end);
    };
    t.timers = () => timers.length;
    // DisplayConfig tells of a change a moment later
    const set = on => {
        if (t.on === on)
            return;
        t.on = on;
        later(1, () => [...t.changed].forEach(c => c()));
    };
    const mode = m => {
        gsd = m;
        set(m === 'normal');
    };
    const usedCallbacks = new Set();
    t.touch = () => {
        used = clock;
        idle?.();
        unidle?.();
        unidle = null;
        idle = later(30000, () => {
            if (unidle)
                before = 'blank';
            else
                mode('blank');
        });
        if (gsd === 'blank')
            mode('normal');
        [...usedCallbacks].forEach(c => c());
    };
    // the power key on the lit lock screen; AFTER, how long the shield's fade takes; HELD, how long the key is down
    t.darken = (after = 0, held = 0) => {
        t.touch();
        if (held)
            later(held, () => (used = clock));
        if (after)
            later(after, () => set(false));
        else
            set(false);
    };
    const signals = new Set();
    const shield = {
        active: true,
        locked: true,
        connect(_name, callback) {
            signals.add(callback);
            return callback;
        },
        disconnect: callback => signals.delete(callback),
        emit(_name) {
            [...signals].forEach(s => s());
        },
        _wakeUpScreen() {
            if (this.active)
                this.emit('wake-up-screen');
        },
    };
    shield.connect('wake-up-screen', () => {
        t.asked++;
        if (unidle) {
            unidle();
        } else {
            if (gsd !== 'blank')
                return;
            before = gsd;
            mode('normal');
        }
        unidle = later(15000, () => {
            unidle = null;
            mode(before);
        });
    });
    const panel = () => ({
        isOff: () => !t.on,
        turnOn: () => set(true),
        onChanged: callback => {
            t.changed.add(callback);
            return () => t.changed.delete(callback);
        },
    });
    const atEar = () => t.ear;
    t.wake = new WakeScreen({
        shield, panel: panel(), blank: () => set(false), atEar, now: () => clock, later,
        onceUsed: callback => {
            usedCallbacks.add(callback);
            return () => usedCallbacks.delete(callback);
        },
    });
    t.ring = new RingScreen({
        calls: [t.call, t.internet], sound: t.sound, panel: panel(), wake: () => {
            t.woken++;
            shield._wakeUpScreen();
        }, atEar,
        onAway: callback => {
            away.add(callback);
            return () => away.delete(callback);
        },
        idleMs: () => clock - used, now: () => clock, later,
    });
    return t;
}

let t = rig();
t.pass(40000);
t.call.set(true);
t.pass(60000);
check('A: it rings for a minute: lit all the time', t.on && t.dark < 100, `dark for ${t.dark} ms`);
t.call.set(false);
t.pass(5000);
check('A: it ends: still lit for a moment', t.on);
t.pass(10100);
check('A: then dark', !t.on);
const asked = t.asked;
t.pass(60000);
check('A: and nobody asks any more', !t.on && t.asked === asked && t.timers() === 0);

for (const seconds of [3, 16, 27, 29.7]) {
    t = rig();
    t.darken();
    t.pass(seconds * 1000);
    t.sound.set(true);
    t.pass(1000);
    check(`B: ${seconds} s after the power key: lit within a second`, t.on);
    t.pass(60000);
    check(`B: ${seconds} s after the power key: on for a minute`, t.on && t.dark < 1000, `dark for ${t.dark} ms`);
    t.sound.set(false);
    t.pass(15100);
    check(`B: ${seconds} s after the power key: then dark`, !t.on);
}

t = rig();
t.touch();
t.pass(5000);
t.call.set(true);
t.pass(60000);
check('C: gsd-power\'s idle watch takes it off for a moment only', t.on && t.dark < 1000, `dark for ${t.dark} ms`);

t = rig();
t.pass(40000);
t.call.set(true);
t.pass(12000);
t.darken();
t.pass(60000);
check('D: turned off by hand: it stays dark', !t.on && t.dark === 60000, `dark for ${t.dark} ms`);
t.call.set(false);
t.pass(5000);
t.call.set(true);
t.pass(1000);
check('D: the next ringing lights it', t.on);

for (const [before, after, held] of [[1900, 0, 0], [500, 0, 0], [1500, 1550, 0], [300, 900, 0], [50, 900, 200], [900, 900, 0]]) {
    const name = `K: the power key ${before} ms before, dark ${after} ms after it, held for ${held} ms`;
    for (const source of ['sound', 'call']) {
        t = rig();
        t.touch();
        t.pass(5000);
        t.darken(after, held);
        t.pass(before);
        t[source].set(true);
        t.pass(2500);
        check(`${name}, ${source}: lit`, t.on);
        t.pass(20000);
        check(`${name}, ${source}: and stays lit`, t.on && t.dark < 1000, `dark for ${t.dark} ms`);
        t.darken(900);
        t.pass(30000);
        check(`${name}, ${source}: the key while it rings: dark`, !t.on && t.dark > 28000, `dark for ${t.dark} ms`);
    }
}

t = rig();
t.pass(40000);
t.ear = true;
t.call.set(true);
t.pass(30000);
check('E: at the ear: dark, nobody asked', !t.on && t.asked === 0 && t.woken === 0);
t.away();
t.pass(700);
check('E: away from the ear: lit at once', t.on);
t.touch();
t.pass(500);
t.ear = true;
t.darken();
t.pass(20000);
check('E: a touch, and to the ear: dark', !t.on);
t.away();
t.pass(700);
check('E: that was not by hand: lit again away from it', t.on);

t = rig();
t.pass(40000);
t.sound.set(true);
t.pass(20000);
t.call.set(true);
t.pass(20000);
t.sound.set(false);
t.pass(40000);
check('F: an alarm, and a call during it: lit until the last ends', t.on && t.dark === 0, `dark for ${t.dark} ms`);
t.call.set(false);
t.pass(15100);
check('F: then dark', !t.on);

t = rig();
t.pass(40000);
t.sound.set(true);
t.pass(5000);
const gaps = (count, every) => {
    let lit = false;
    for (let i = 0; i < count; i++) {
        t.pass(every - 20);
        lit ||= t.on;
        t.sound.set(false);
        t.pass(20);
        t.sound.set(true);
    }
    return lit;
};
let woken = t.woken;
gaps(3, 3000);
check('H: gaps in the sound: lit, and no gap asks for the screen', t.on && t.woken - woken <= 1, `${t.woken - woken}`);
t.darken();
woken = t.woken;
check('H: turned off by hand: the gaps do not light it', !gaps(20, 3000) && !gaps(30, 990) && !t.on &&
    t.woken === woken);
t.sound.set(false);
t.pass(1100);
t.sound.set(true);
t.pass(1000);
check('H: a real end, and the next sound: lit', t.on);
t.sound.set(false);
t.pass(20000);
check('H: then dark, nothing left over', !t.on && t.timers() === 0);

t = rig();
t.pass(40000);
t.call.set(true);
t.pass(500);
t.darken();
t.pass(500);
t.sound.set(true);
t.internet.set(true);
t.pass(12000);
check('I: turned off by hand before its ringtone began: dark', !t.on);
t.internet.set(false);
t.call.set(false);
t.sound.set(false);
t.pass(200);
t.call.set(true);
t.pass(700);
check('I: another call 200 ms after it: lit', t.on);
t.call.set(false);
t.pass(40000);
t.sound.set(true);
t.pass(1000);
t.darken();
t.pass(3000);
t.call.set(true);
t.pass(700);
check('I: a call during an alarm turned off by hand: lit', t.on);

t = rig();
t.pass(40000);
t.sound.set(true);
t.pass(20000);
t.sound.set(false);
t.ring.destroy();
check('G: destroy() in a gap: only gsd-power\'s own timer is left', t.timers() === 1, `${t.timers()}`);
t.pass(15100);
check('G: destroy(): dark as ever, nothing left over', !t.on && t.timers() === 0 && t.call.handlers.size === 0 && t.sound.handlers.size === 0 &&
    t.changed.size === 1);

console.log(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`);
if (failures > 0)
    throw new Error(`${failures} failed`);
