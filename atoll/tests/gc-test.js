// gc.sh's test: shell-atoll/gc.js on gjs alone, with a stand-in for the stage and timers named as GJS names its own
// (argv: the names, which gc.sh has looked up in libgjs), each due in 10 s as GJS's are.
//   A  the screen still after a paint: every collection timer runs, any other timer does not
//   B  the screen drawing on: none runs until it is still
//   C  no paint, or destroyed: none runs, and nothing of the part is left on the stage
import GLib from 'gi://GLib';
import System from 'system';

import {CollectWhenStill} from '../shell-atoll/gc.js';

let failed = 0;
const check = (what, ok) => {
    print(`${ok ? 'ok' : 'FAILED'}: ${what}`);
    if (!ok)
        failed++;
};
const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

const handlers = new Map();
globalThis.global = {
    stage: {
        connect(signal, handler) {
            handlers.set(handlers.size + 1, [signal, handler]);
            return handlers.size;
        },
        disconnect: id => handlers.delete(id),
    },
};
const paint = () => handlers.forEach(([signal, handler]) => signal === 'after-paint' && handler());

// a timer due in 10 s; ran says whether it has run
function timer(name) {
    const t = {ran: false};
    t.id = GLib.timeout_add(GLib.PRIORITY_LOW, 10000, () => {
        t.ran = true;
        return GLib.SOURCE_REMOVE;
    });
    GLib.MainContext.default().find_source_by_id(t.id).set_name(name);
    t.drop = () => t.ran || GLib.source_remove(t.id);
    return t;
}

async function main() {
    const names = ARGV;
    check(`${names.length} names of GJS's timer`, names.length === 2);
    const before = timer(names[0]);
    const part = new CollectWhenStill();
    const timers = names.map(timer);
    const other = timer('an app\'s own timer');
    await wait(700);
    check('C no paint: none runs', !before.ran && !timers.some(t => t.ran));
    paint();
    await wait(700);
    check('A still after a paint: one from before the part has run', before.ran);
    timers.forEach((t, i) => check(`A still after a paint: "${names[i]}" has run`, t.ran));
    check('A another timer has not', !other.ran);

    const drawing = timer(names[0]);
    for (let i = 0; i < 10; i++) {
        paint();
        // eslint-disable-next-line no-await-in-loop
        await wait(100);
    }
    check('B a second of drawing: it has not run', !drawing.ran);
    await wait(700);
    check('B then still: it has', drawing.ran);

    const late = timer(names[0]);
    paint();
    part.destroy();
    await wait(700);
    check('C destroyed after a paint: it has not run', !late.ran);
    check('C destroyed: nothing connected', handlers.size === 0);
    late.drop();
    other.drop();
}

const loop = new GLib.MainLoop(null, false);
main().catch(e => {
    logError(e);
    failed++;
}).finally(() => loop.quit());
loop.run();
System.exit(failed ? 1 : 0);
