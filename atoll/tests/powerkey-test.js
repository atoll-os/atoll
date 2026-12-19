// powerkey.sh's test: shell-atoll/powerkey.js on gjs alone, with stand-ins for the panel, the clock and the power key,
// and DisplayPanel with a stand-in mutter DisplayConfig on the test's own bus, served from the same connection and main
// loop as in the shell.
//   A  the panel off: a press is taken from gsd-media-keys and asks for the panel
//   B  the panel on for a while: a press goes to gsd-media-keys (it suspends as before)
//   C  the panel just came on (gsd-power was quicker than the shell): a press within the grace is taken, one after it
//      is not
//   C2 the screen fading to black with the panel still on (the shield's idle lightbox): a press is taken, it does not
//      ask for the panel; without the fade it goes to gsd-media-keys again
//   D  no power key to take: logged, nothing breaks; destroy() gives the key and the watch back
//   E  DisplayPanel without DisplayConfig on the bus: the panel counts as on
//   F  DisplayPanel follows PowerSaveMode: on, off, on again, each change told
//   G  PowerKeyWake on a DisplayPanel: a press on the dark panel is taken, one just after it came on too
//   H  destroy(): no more changes told
//   I  the panel still off WAKE_CHECK_MS after the press asked for it: turned on directly; on by then: left alone
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {DISPLAY, DISPLAY_PATH, DisplayPanel, PowerKeyWake, WAKE_CHECK_MS, WAKE_GRACE_MS} from '../shell-atoll/powerkey.js';

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`TEST ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
    if (!ok)
        failures++;
}

function rig({off = false, hookable = true} = {}) {
    const t = {off, fading: false, clock: 10000, handler: null, changed: null, restored: false, unwatched: false,
        woken: 0, turnedOn: 0, checks: []};
    t.part = new PowerKeyWake({
        hookPowerKey: handler => {
            if (!hookable)
                return null;
            t.handler = handler;
            return () => (t.restored = true);
        },
        panel: {
            isOff: () => t.off,
            turnOn: () => t.turnedOn++,
            onChanged: callback => {
                t.changed = callback;
                return () => (t.unwatched = true);
            },
        },
        fading: () => t.fading,
        wake: () => t.woken++,
        now: () => t.clock,
        later: (ms, callback) => {
            const check = {ms, callback, cancelled: false};
            t.checks.push(check);
            return () => (check.cancelled = true);
        },
    });
    t.set = value => {
        t.off = value;
        t.changed();
    };
    return t;
}

let t = rig({off: true});
check('A: the panel off, a press is taken', t.handler() === true);
check('A: and asks for the panel', t.woken === 1, `woken ${t.woken}`);

t = rig({off: false});
check('B: the panel on, a press goes to gsd-media-keys', t.handler() === false && t.woken === 0);
t.set(true);
t.clock += 60000;
check('B: the panel turned off, a press is taken', t.handler() === true);

t.set(false);
t.clock += WAKE_GRACE_MS - 100;
check('C: a press just after the panel came on is taken', t.handler() === true);
t.clock += 200;
check('C: a press after the grace goes to gsd-media-keys', t.handler() === false);
t.set(false);
t.clock += 10;
check('C: the panel staying on does not restart the grace', t.handler() === false);

t = rig({off: false});
t.clock += 65000;
t.fading = true;
check('C2: the screen fading, a press is taken', t.handler() === true && t.woken === 0, `woken ${t.woken}`);
t.fading = false;
check('C2: the fade lifted, a press goes to gsd-media-keys', t.handler() === false);
t.fading = true;
t.set(true);
check('C2: the panel off behind the lightbox, a press is taken and asks for the panel', t.handler() === true &&
    t.woken === 1, `woken ${t.woken}`);

t.part.destroy();
check('D: destroy() gives the key and the watch back', t.restored && t.unwatched);

t = rig({off: true});
t.handler();
check('I: a press on the dark panel checks it after WAKE_CHECK_MS', t.checks.length === 1 &&
    t.checks[0].ms === WAKE_CHECK_MS);
t.checks[0].callback();
check('I: still off (WakeUpScreen unanswered): turned on directly', t.turnedOn === 1, `turned on ${t.turnedOn}`);
t.handler();
t.set(false);
t.checks[1].callback();
check('I: on by then: left alone', t.turnedOn === 1, `turned on ${t.turnedOn}`);
t.set(true);
t.handler();
t.handler();
check('I: a second press replaces the pending check', t.checks[2].cancelled && !t.checks[3].cancelled);
t.part.destroy();
check('I: destroy() cancels the pending check', t.checks[3].cancelled);
t = rig({hookable: false});
t.part.destroy();
check('D: without a power key to take, destroy() still ends the watch', t.unwatched);

// ---- DisplayPanel on a stand-in DisplayConfig ------------------------------------------------------------------------
const settle = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));
async function until(cond, ms = 3000) {
    const end = GLib.get_monotonic_time() + ms * 1000;
    while (!cond() && GLib.get_monotonic_time() < end)
        await settle(20);
    return cond();
}

const bus = Gio.bus_get_sync(Gio.BusType.SESSION, null);

let lonely = new DisplayPanel(bus);
let told = 0;
lonely.onChanged(() => told++);
await until(() => told > 0);
check('E: without DisplayConfig, the panel counts as on', told > 0 && !lonely.isOff(), `told ${told}`);
lonely.destroy();

const display = {mode: 0};
const displayObject = Gio.DBusExportedObject.wrapJSObject(`<node><interface name="${DISPLAY}">
  <property name="PowerSaveMode" type="i" access="readwrite"/></interface></node>`, {
    get PowerSaveMode() {
        return display.mode;
    },
});
displayObject.export(bus, DISPLAY_PATH);
await new Promise(resolve => Gio.bus_own_name_on_connection(bus, DISPLAY, Gio.BusNameOwnerFlags.NONE,
    () => resolve(), null));
const setMode = mode => {
    display.mode = mode;
    displayObject.emit_property_changed('PowerSaveMode', new GLib.Variant('i', mode));
    displayObject.flush();
};

const panel = new DisplayPanel(bus);
told = 0;
panel.onChanged(() => told++);
await until(() => told > 0);
check('F: the panel on', told === 1 && !panel.isOff(), `told ${told}`);
setMode(3);
check('F: PowerSaveMode 3, the panel off', await until(() => panel.isOff()) && told === 2, `told ${told}`);
setMode(0);
check('F: PowerSaveMode 0, the panel on again', await until(() => !panel.isOff()) && told === 3, `told ${told}`);

let handler = null, woken = 0;
const keyed = new PowerKeyWake({
    hookPowerKey: h => {
        handler = h;
        return () => {};
    },
    panel: new DisplayPanel(bus),
    wake: () => woken++,
});
await settle(100);
check('G: on a DisplayPanel, the lit panel hands a press on', handler() === false && woken === 0);
setMode(3);
await settle(100);
check('G: on a DisplayPanel, a press on the dark panel is taken and wakes', handler() === true && woken === 1);
setMode(0);
await settle(100);
check('G: on a DisplayPanel, a press just after the panel came on is taken', handler() === true && woken === 1);
keyed.destroy();

panel.destroy();
const before = told;
setMode(3);
await settle(200);
check('H: after destroy(), no change is told', told === before, `told ${told - before} more`);

console.log(failures ? `TEST ${failures} FAILED` : 'TEST ALL PASSED');
if (failures)
    imports.system.exit(1);
