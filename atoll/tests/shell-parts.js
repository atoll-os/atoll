// shell-parts.sh's automation script, inside GNOME Shell started with --mode=atoll. After each part's checks the part is
// destroyed and the shell must be as it was.
//   keyhaptics  a key of GNOME's on-screen keyboard pressed: one TriggerFeedback for feedbackd (a stand-in on the
//               session bus), and the key is still pressed; also for a keyboard made anew; none once destroyed
//   mipmaps     a window opened after the part and one it finds: set_create_mipmaps(false), true again once destroyed
//               (mutter has no getter, so the calls are listened to)
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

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
async function until(cond, ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if (cond())
            return true;
        await sleep(50);
    }
    return cond();
}

let started = false;
export function init() {
    if (!Main.layoutManager._startingUp) {
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            run().catch(fail);
            return GLib.SOURCE_REMOVE;
        });
    }
    GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 150, () => {
        say('FAIL', 'the test did not end');
        Meta.exit(Meta.ExitCode.ERROR);
        return GLib.SOURCE_REMOVE;
    });
}
function fail(e) {
    logError(e);
    Meta.exit(Meta.ExitCode.ERROR);
}

const FEEDBACK = `<node><interface name="org.sigxcpu.Feedback"><method name="TriggerFeedback">
    <arg type="s" direction="in"/><arg type="s" direction="in"/><arg type="a{sv}" direction="in"/>
    <arg type="i" direction="in"/><arg type="u" direction="out"/></method></interface></node>`;

async function keyhaptics(part) {
    const events = [];
    const feedbackd = Gio.DBusExportedObject.wrapJSObject(FEEDBACK, {
        TriggerFeedback: (_app, event) => events.push(event),
    });
    feedbackd.export(Gio.DBus.session, '/org/sigxcpu/Feedback');
    let owned = false;
    Gio.DBus.session.own_name('org.sigxcpu.Feedback', Gio.BusNameOwnerFlags.NONE, () => (owned = true), null);
    await until(() => owned, 5000);

    const a11y = new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.applications'});
    const keyboard = async on => {
        a11y.set_boolean('screen-keyboard-enabled', on);
        await until(() => !!Main.keyboard._keyboard === on, 5000);
    };
    const findKey = actor => typeof actor.press === 'function' && actor.keyButton ? actor :
        actor.get_children().map(findKey).find(k => k) ?? null;
    // presses the first key; how often feedbackd and the key's own signal heard of it
    const press = async () => {
        const key = findKey(Main.keyboard._keyboard);
        let pressed = 0;
        const id = key.connect('pressed', () => pressed++);
        events.length = 0;
        key.press();
        await sleep(300);
        key.disconnect(id);
        key.keyButton.remove_style_pseudo_class('active');
        return JSON.stringify([events, pressed]);
    };
    await keyboard(true);
    let heard = await press();
    check('keyhaptics: a key ticks once and is pressed', heard === '[["button-released"],1]', heard);
    await keyboard(false);
    await keyboard(true);
    heard = await press();
    check('keyhaptics: and in a keyboard made anew', heard === '[["button-released"],1]', heard);
    part.destroy();
    heard = await press();
    check('keyhaptics: destroyed: no tick, the key is pressed', heard === '[[],1]', heard);
    await keyboard(false);
    await keyboard(true);
    heard = await press();
    check('keyhaptics: destroyed: nor in a keyboard made anew', heard === '[[],1]', heard);
}

async function mipmaps(part) {
    const said = new Map();         // a window's texture: what was last said of its mipmaps
    const proto = Meta.ShapedTexture.prototype;
    const real = proto.set_create_mipmaps;
    proto.set_create_mipmaps = function (on) {
        said.set(this, on);
        return real.call(this, on);
    };
    const of = window => said.get(window.get_compositor_private().get_texture());
    const window = await open('atoll-first');
    check('mipmaps: none for a window that opens', of(window) === false, `${of(window)}`);
    part.destroy();
    check('mipmaps: destroyed: on again', of(window) === true, `${of(window)}`);
    const later = await open('atoll-second');
    check('mipmaps: destroyed: a new window is left alone', of(later) === undefined, `${of(later)}`);
    const again = new part.constructor();
    check('mipmaps: none for the windows there are at the start', of(window) === false && of(later) === false,
        `${of(window)} ${of(later)}`);
    again.destroy();
    proto.set_create_mipmaps = real;
}

// a window of the test's own app, once it is drawn
async function open(title) {
    Gio.Subprocess.new(['gjs', '-m', `${DIR}/gestures-client.js`, title], Gio.SubprocessFlags.STDIN_PIPE);
    const window = () => global.display.list_all_windows().find(w => w.title === title);
    if (!await until(() => window()?.get_compositor_private()?.get_texture() && !window().is_hidden(), 20000))
        throw new Error(`no window ${title}`);
    await sleep(300);
    return window();
}

export async function run() {
    if (started)
        return;
    started = true;
    try {
        const atoll = () => Main.extensionManager.lookup('shell@atoll')?.stateObj;
        await until(() => atoll()?._started, 30000);
        // a part's object, taken out of the extension: the test destroys it, not the extension
        const take = name => {
            const i = atoll()._running.indexOf(name);
            atoll()._running.splice(i, 1);
            return atoll()._parts.splice(i, 1)[0];
        };
        Main.screenShield.deactivate(false);
        await until(() => !Main.screenShield.locked, 30000);
        await keyhaptics(take('keyhaptics'));
        await mipmaps(take('mipmaps'));
        say(failures ? `${failures} FAILED` : 'ALL PASSED');
        Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
    } catch (e) {
        fail(e);
    }
}
