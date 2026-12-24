// keyhaptics.sh's automation script, inside GNOME Shell started with --mode=atoll: a stand-in for feedbackd counts the
// ticks that shell@atoll asks for.
//   A  a key ticks once as the finger lands, and not again as it lifts
//   B  each step of the text cursor ticks once, and still moves the cursor (Atoll's shell only, which has the steps)
//   C  a second one of these parts adds its ticks, and takes them away as it goes: the functions are as before
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Keyboard from 'resource:///org/gnome/shell/ui/keyboard.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const DIR = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
const say = (...a) => console.log(['TEST', ...a].join(' '));
let failures = 0;
function check(name, ok, detail = '') {
    say(ok ? 'PASS' : 'FAIL', name, detail);
    if (!ok)
        failures++;
}
const sleep = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

const FEEDBACK = `<node><interface name="org.sigxcpu.Feedback"><method name="TriggerFeedback">
<arg type="s" direction="in"/><arg type="s" direction="in"/><arg type="a{sv}" direction="in"/><arg type="i" direction="in"/>
<arg type="u" direction="out"/></method></interface></node>`;

function findKey(actor, text) {
    if (actor._commitString === text && actor.keyButton)
        return actor;
    for (const child of actor.get_children()) {
        const key = findKey(child, text);
        if (key)
            return key;
    }
    return null;
}

async function test() {
    let ticks = 0;
    const service = Gio.DBusExportedObject.wrapJSObject(FEEDBACK, {TriggerFeedback: () => ++ticks});
    service.export(Gio.DBus.session, '/org/sigxcpu/Feedback');
    Gio.bus_own_name_on_connection(Gio.DBus.session, 'org.sigxcpu.Feedback', Gio.BusNameOwnerFlags.REPLACE, null, null);

    new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.applications'}).set_boolean('screen-keyboard-enabled', true);
    for (let i = 0; i < 100 && !Main.keyboard._keyboard; i++)
        await sleep(100);
    const keyboard = Main.keyboard._keyboard;
    const controller = keyboard._keyboardController;
    controller.commit = () => Promise.resolve();
    let sent = 0;
    controller.keyvalPress = () => sent++;
    controller.keyvalRelease = () => {};
    await sleep(500);

    // what the shell calls in any case, from shell@atoll's own copy of the part
    const {KeyHaptics} = await import(`file://${DIR}/share/gnome-shell/extensions/shell@atoll/keyhaptics.js`);
    const counted = async action => {
        const before = ticks;
        action();
        await sleep(300);
        return ticks - before;
    };

    const press = () => {
        const key = findKey(keyboard._layers['default'], 'a');
        key.press();
        key.release();
    };
    let n = await counted(press);
    check('A key ticks once', n === 1, `${n}`);

    const proto = Keyboard.Keyboard.prototype;
    if (proto._moveCursor) {
        n = await counted(() => [true, true, false].forEach(forward => keyboard._moveCursor(forward)));
        check('B three steps tick three times', n === 3, `${n}`);
        check('B and move the cursor', sent === 3, `${sent}`);
    } else {
        say('SKIP B this shell has no steps');
    }

    // one more on top, as the shell's own is not in reach: it adds its ticks and takes them away again
    const {_addRowKeys: addRowKeys, _moveCursor: moveCursor} = proto;
    const second = new KeyHaptics();
    if (moveCursor) {
        n = await counted(() => keyboard._moveCursor(true));
        check('C a second part adds a tick', n === 2, `${n}`);
    }
    second.destroy();
    check('C the functions are back', proto._addRowKeys === addRowKeys && proto._moveCursor === moveCursor);
    n = await counted(press);
    check('C a key ticks once again', n === 1, `${n}`);
}

// GNOME Shell connects to the end of its start only once this file is loaded. If the start was faster, it never calls run()
export function init() {
    if (!Main.layoutManager._startingUp)
        run().catch(logError).finally(() => global.context.terminate());
}

export async function run() {
    try {
        await test();
    } catch (e) {
        say('FAIL', `${e}\n${e.stack}`);
        failures++;
    }
    if (!failures)
        say('ALL PASSED');
    global.context.terminate();
}
