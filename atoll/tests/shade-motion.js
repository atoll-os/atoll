// shade-motion.sh's script: shell-atoll/shademotion.js on gjs alone, no shell (the spring and the slot rules of the
// shade's edit mode, #115).
import GLib from 'gi://GLib';

import {DROP_SPRING, EDGE_SPEED, EDGE_ZONE, Spring, edgeScroll, slotFor} from '../shell-atoll/shademotion.js';

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
    if (!ok)
        failures++;
}
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

// A  the spring ends at its target and at rest, whatever its damping
for (const damping of [0.4, 0.8, 1, 1.6]) {
    const s = new Spring({from: 100, to: 0, velocity: 0, damping});
    check(`A: damping ${damping} ends at the target`, s.valueAt(s.duration) === 0 && s.velocityAt(s.duration) === 0 &&
        s.duration > 0, `${s.duration} ms`);
    check(`A: damping ${damping} is at rest a frame before its duration`, Math.abs(s.valueAt(s.duration - 16)) < 1,
        `${s.valueAt(s.duration - 16)}`);
}
const rest = new Spring({from: 5, to: 5});
check('A: a spring already at its target is at rest at once', rest.atRest && rest.valueAt(0) === 5 && rest.duration === 0);

// B  a start velocity is the first step's velocity, in px/ms, and moves the first frames that way
for (const damping of [0.5, 1, 2]) {
    const s = new Spring({from: 0, to: 0, velocity: 1.5, damping});
    check(`B: damping ${damping}: the velocity at 0 is the start velocity`, near(s.velocityAt(0), 1.5, 1e-9),
        `${s.velocityAt(0)}`);
    check(`B: damping ${damping}: the first frame goes the way of the velocity`, s.valueAt(16) > 0 && near(s.valueAt(1), 1.5, 0.1),
        `${s.valueAt(16)}`);
}
const flung = new Spring({from: 200, to: 0, velocity: -2});
check('B: a fling towards the target is faster than none', flung.valueAt(50) < new Spring({from: 200, to: 0}).valueAt(50));

// C  critical damping does not cross the target from rest, nor with a start velocity away from it
for (const [from, velocity] of [[100, 0], [-100, 0], [100, 0.5], [-100, -0.5]]) {
    const s = new Spring({from, to: 0, velocity});
    let crossed = false;
    for (let t = 0; t <= s.duration; t += 4) {
        if (Math.sign(s.valueAt(t)) === -Math.sign(from) && Math.abs(s.valueAt(t)) > 1e-6)
            crossed = true;
    }
    check(`C: critically damped from ${from} at ${velocity} px/ms does not cross`, !crossed);
}
const ring = new Spring({from: 100, to: 0, damping: 0.4});
let under = false;
for (let t = 0; t <= ring.duration; t += 4)
    under ||= ring.valueAt(t) < -1;
check('C: an underdamped spring does cross, so the check above means something', under);

// D  the duration is finite and the drop spring's is short
for (const damping of [0, 0.05, 1, 5, 50]) {
    const s = new Spring({from: 300, to: 0, velocity: 1, damping});
    check(`D: damping ${damping}: the duration is finite`, Number.isFinite(s.duration) && s.duration <= 5000, `${s.duration} ms`);
}
const drop = new Spring({from: 80, to: 0, velocity: 0.3, ...DROP_SPRING});
check('D: the drop spring settles within 600 ms', drop.duration > 0 && drop.duration <= 600, `${drop.duration} ms`);
let threw = false;
try {
    new Spring({from: 0, to: 1, stiffness: 0});
} catch (e) {
    threw = e instanceof RangeError;
}
check('D: a spring without stiffness is refused', threw);

// E  the gap's slot: hysteresis keeps it still on a border
check('E: inside the slot nothing moves', slotFor(40, 100, 4, 0, 25) === 0);
check('E: just over the border the gap stays', slotFor(110, 100, 4, 0, 25) === 0);
check('E: far enough over the border it moves', slotFor(130, 100, 4, 0, 25) === 1);
check('E: back over the border the gap stays too', slotFor(90, 100, 4, 1, 25) === 1);
check('E: far enough back it returns', slotFor(70, 100, 4, 1, 25) === 0);
check('E: past the ends it stays in the first and the last slot', slotFor(-50, 100, 4, 0, 25) === 0 &&
    slotFor(900, 100, 4, 3, 25) === 3);
check('E: it can jump several slots', slotFor(350, 100, 4, 0, 25) === 3);

// F  edge scroll
check('F: none in the middle', edgeScroll(300, 600) === 0);
check('F: towards the start at the top edge, at full speed', edgeScroll(0, 600) === -EDGE_SPEED);
check('F: towards the end at the bottom edge, at full speed', edgeScroll(600, 600) === EDGE_SPEED);
check('F: slower further from the edge', Math.abs(edgeScroll(EDGE_ZONE / 2, 600)) < EDGE_SPEED &&
    edgeScroll(EDGE_ZONE / 2, 600) < 0);
check('F: none at the zone\'s border', edgeScroll(EDGE_ZONE, 600) === 0);

console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
    imports.system.exit(failures ? 1 : 0);
    return GLib.SOURCE_REMOVE;
});
