// screenshotchord.sh's test, on gjs alone with a manual clock.
//   A  power then volume down within 150 ms, and the other order: one shot, nothing forwarded
//   B  a lone key is forwarded after 150 ms, not before; a second press after the window starts again
//   C  a late second key (past the window) is no chord: both forwarded, no shot
//   D  the same key twice is no chord; no screenshot allowed (screen off, locked, a system prompt): forwarded at once,
//      no chord; a key waiting when that changes goes on with the next press
//   E  destroy() forwards a waiting key; accelerators.js filters run in order (`first` before the others), restore
//      cleanly in any order
import {COMBINE_MS, ScreenshotChord} from '../shell-atoll/screenshotchord.js';
import {addAcceleratorFilter} from '../shell-atoll/accelerators.js';

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`TEST ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
    if (!ok)
        failures++;
}

function rig({on = true} = {}) {
    const t = {now: 0, timers: new Map(), id: 0, shots: 0, passed: [], on};
    t.advance = ms => {
        t.now += ms;
        for (const [id, [at, cb]] of [...t.timers].sort((a, b) => a[1][0] - b[1][0])) {
            if (at <= t.now) {
                t.timers.delete(id);
                cb();
            }
        }
    };
    t.chord = new ScreenshotChord({
        allowed: () => t.on,
        shoot: () => t.shots++,
        setTimer: (ms, cb) => {
            t.timers.set(++t.id, [t.now + ms, cb]);
            return t.id;
        },
        clearTimer: id => t.timers.delete(id),
    });
    t.press = kind => t.chord.press(kind, () => t.passed.push(kind));
    return t;
}

{
    let t = rig();
    t.press('power'); t.advance(100); t.press('volumedown'); t.advance(500);
    check('A power then volume down', t.shots === 1 && t.passed.length === 0 && t.timers.size === 0);
    t = rig();
    t.press('volumedown'); t.advance(COMBINE_MS - 1); t.press('power'); t.advance(500);
    check('A volume down then power', t.shots === 1 && t.passed.length === 0);
}
{
    const t = rig();
    t.press('power'); t.advance(COMBINE_MS - 1);
    check('B held back inside the window', t.passed.length === 0);
    t.advance(1);
    check('B forwarded at 150 ms', t.passed.join() === 'power' && t.shots === 0);
    t.press('volumedown'); t.advance(COMBINE_MS);
    check('B next press starts again', t.passed.join() === 'power,volumedown');
}
{
    const t = rig();
    t.press('power'); t.advance(COMBINE_MS + 20); t.press('volumedown'); t.advance(500);
    check('C late second key is no chord', t.shots === 0 && t.passed.join() === 'power,volumedown');
}
{
    let t = rig();
    t.press('power'); t.advance(50); t.press('power'); t.advance(500);
    check('D same key twice', t.shots === 0 && t.passed.join() === 'power,power');
    t = rig({on: false});
    t.press('power'); t.press('volumedown');
    check('D not allowed: at once, no chord', t.shots === 0 && t.passed.join() === 'power,volumedown');
    t = rig();
    t.press('volumedown'); t.on = false; t.press('power');
    check('D locked while a key waits: both go on in order, no shot', t.shots === 0 &&
        t.passed.join() === 'volumedown,power' && t.timers.size === 0, t.passed.join());
}
{
    const t = rig();
    t.press('power'); t.chord.destroy();
    check('E destroy forwards a waiting key', t.passed.join() === 'power' && t.timers.size === 0);

    const log = [];
    const service = {_emitAcceleratorActivated(a) {
        log.push(`gsd${a}`);
    }};
    const original = service._emitAcceleratorActivated;
    const r1 = addAcceleratorFilter(service, (a, d, ts, pass) => {
        log.push('f1'); pass();
    });
    const r2 = addAcceleratorFilter(service, (a, d, ts, pass) => {
        log.push('f2'); a === 9 ? null : pass();
    });
    service._emitAcceleratorActivated(1, 0, 0);
    check('E filters in order, then the original', log.join() === 'f1,f2,gsd1', log.join());
    log.length = 0;
    service._emitAcceleratorActivated(9, 0, 0);
    check('E a filter can take the key', log.join() === 'f1,f2');
    r1();
    log.length = 0;
    service._emitAcceleratorActivated(1, 0, 0);
    check('E the first removed leaves the second', log.join() === 'f2,gsd1', log.join());
    r2();
    check('E the last removed restores the shell\'s method', service._emitAcceleratorActivated === original);
    log.length = 0;
    const r3 = addAcceleratorFilter(service, (a, d, ts, pass) => {
        log.push('f3'); pass();
    });
    const r4 = addAcceleratorFilter(service, (a, d, ts, pass) => {
        log.push('f4'); pass();
    }, {first: true});
    service._emitAcceleratorActivated(2, 0, 0);
    check('E first: before the filters already there', log.join() === 'f4,f3,gsd2', log.join());
    log.length = 0;
    let later = null;
    const r5 = addAcceleratorFilter(service, (a, d, ts, pass) => {
        later = pass;
    }, {first: true});
    service._emitAcceleratorActivated(3, 0, 0);
    check('E a key held back reaches no one yet', log.length === 0);
    later();
    check('E passed later, it runs the rest of the chain', log.join() === 'f4,f3,gsd3', log.join());
    r4(); r5(); r3();
    check('E removed in another order, the method is restored', service._emitAcceleratorActivated === original);
    check('E no service method: null', addAcceleratorFilter({}, () => {}) === null);
}
if (failures > 0) {
    console.log(`${failures} failed`);
    imports.system.exit(1);
}
console.log('all passed');
