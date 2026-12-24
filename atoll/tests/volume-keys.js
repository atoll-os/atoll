// volume-keys.sh's automation script, inside a headless GNOME Shell in the atoll mode. An app (test.atoll.Camera) is in
// front; what it does not get goes on to gnome-settings-daemon (a stand-in that counts).
//   A  nobody asked: the keys are the volume's
//   B  the app asked: it gets up and down, once for each press however long the key is held
//   C  another process that says it is that app, and one with the app's own id behind it, are refused
//   D  on the lock screen, in the overview, with the panel off, in a call and while it rings: the volume's
//   E  another app in front: the volume's, also when the first is back, until it asks again
//   F  the app gives the keys back; the app is killed: the volume's
//   G  the extension off: the volume's, and nobody can ask
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const DIR = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
const [CAMERA, OTHER] = ['test.atoll.Camera', 'test.atoll.Other'];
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
async function until(cond, ms = 10000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if (cond())
            return true;
        await sleep(50);
    }
    return cond();
}

const window = id => global.display.list_all_windows().find(w => w.title === id);
const inFront = id => !!window(id) && global.display.focus_window === window(id);

async function open(id) {
    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE});
    for (const [name, value] of [['GDK_DEBUG', 'no-portals'], ['GSK_RENDERER', 'cairo'], ['GTK_A11Y', 'none']])
        launcher.setenv(name, value, true);
    const proc = launcher.spawnv(['gjs', '-m', `${DIR}/volume-keys-client.js`, id]);
    const lines = [];
    const out = new Gio.DataInputStream({base_stream: proc.get_stdout_pipe()});
    const read = () => out.read_line_async(GLib.PRIORITY_DEFAULT, null, (stream, res) => {
        const [line] = stream.read_line_finish_utf8(res);
        if (line === null)
            return;
        lines.push(line);
        read();
    });
    read();
    const app = {
        proc,
        keys: () => lines.filter(l => l.startsWith('key ')).map(l => l.slice(4)).join(' '),
        send: line => proc.get_stdin_pipe().write_all(new TextEncoder().encode(`${line}\n`), null),
        async ask(line) {
            const answers = () => lines.filter(l => l.startsWith('answer '));
            const before = answers().length;
            app.send(line);
            await until(() => answers().length > before);
            return answers()[before]?.slice(7);
        },
    };
    await until(() => inFront(id) && lines.includes('active true'), 30000);
    return app;
}

const connect = () => Gio.DBusConnection.new_for_address_sync(GLib.getenv('DBUS_SESSION_BUS_ADDRESS'),
    Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, null, null);
const DENIED = 'org.freedesktop.DBus.Error.AccessDenied';
// TakeVolumeKeys from this process
const poser = connect();
const pose = () => new Promise(resolve => poser.call('vibeos.Shell', '/vibeos/Shell', 'vibeos.Shell', 'TakeVolumeKeys',
    new GLib.Variant('(sb)', [CAMERA, true]), null, Gio.DBusCallFlags.NONE, -1, null, (bus, res) => {
        try {
            bus.call_finish(res);
            resolve('ok');
        } catch (e) {
            resolve(Gio.DBusError.get_remote_error(e));
        }
    }));

async function test() {
    Main.screenShield.deactivate(false);
    await until(() => !Main.screenShield.locked && Main.sessionMode.currentMode === 'atoll', 30000);
    const atoll = () => Main.extensionManager.lookup('shell@atoll')?.stateObj;
    await until(() => atoll()?._started, 30000);
    check('shell@atoll runs volumekeys', atoll()?._running?.includes('volumekeys'));

    // the keys as gnome-settings-daemon grabs them, and what it would hear
    const service = Main.shellDBusService;
    let heard = 0;
    service._emitAcceleratorSignal = signal => {
        if (signal === 'AcceleratorActivated')
            heard++;
    };
    const gsd = connect();
    for (const key of ['Raise', 'Lower'])
        service._grabAcceleratorForSender(`XF86Audio${key}Volume`, Shell.ActionMode.ALL, 0, gsd.get_unique_name());
    const keyboard = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const [UP, DOWN] = [115, 114];
    let camera = null;
    // resolves with what the camera got and how many presses the volume got: "1/0"
    const press = async (code, ms = 30) => {
        const [before, keys] = [heard, camera.keys()];
        keyboard.notify_key(GLib.get_monotonic_time(), code, Clutter.KeyState.PRESSED);
        await sleep(ms);
        keyboard.notify_key(GLib.get_monotonic_time(), code, Clutter.KeyState.RELEASED);
        await sleep(400);       // the screenshot chord keeps volume down for 150 ms
        return `${camera.keys().slice(keys.length).trim()}/${heard - before}`;
    };
    const is = async (name, want, code = UP, ms = 30) => {
        const got = await press(code, ms);
        check(name, got === want, `${got}, want ${want}${got === want ? '' : `, action mode ${Main.actionMode}, overview ${
            Main.overview.visible}`}`);
    };

    camera = await open(CAMERA);
    check('the app is in front', inFront(CAMERA));
    await is('A nobody asked: up is the volume\'s', '/1');
    const before = heard;
    await press(UP, 1200);
    check('A held: it repeats, for the volume', heard - before > 3, `${heard - before}`);

    check('C another process with its app id is refused', await pose() === DENIED);
    await is('C and the keys stay the volume\'s', '/1');

    check('B the app asks', await camera.ask('take') === 'ok');
    await is('B up is the app\'s', '1/0');
    await is('B down too', '-1/0', DOWN);
    await is('B up held: once', '1/0', UP, 1200);
    await is('B down held: once', '-1/0', DOWN, 1200);

    Main.overview.show();
    await until(() => Main.overview.visible && !Main.overview.animationInProgress);
    await is('D in the overview: the volume\'s', '/1');
    Main.overview.hide();
    await until(() => !Main.overview.visible && inFront(CAMERA));
    await camera.ask('take');
    await is('D then the app\'s', '1/0');

    const calls = connect();
    Gio.bus_own_name_on_connection(calls, 'org.gnome.Calls', 0, null, null);
    await sleep(300);
    const signal = (name, args) => calls.emit_signal(null, '/org/gnome/Calls', 'org.freedesktop.DBus.ObjectManager',
        name, args);
    const path = '/org/gnome/Calls/Call/1';
    for (const [state, what] of [[5, 'a call rings'], [1, 'in a call']]) {
        signal('InterfacesAdded', new GLib.Variant('(oa{sa{sv}})',
            [path, {'org.gnome.Calls.Call': {State: new GLib.Variant('u', state)}}]));
        await sleep(300);
        await is(`D ${what}: the volume's`, '/1');
    }
    signal('InterfacesRemoved', new GLib.Variant('(oas)', [path, ['org.gnome.Calls.Call']]));
    await sleep(300);
    await is('D the call is over: the app\'s', '1/0');

    // an alarm: the role whose volume is to be changed, as rolevolumes.js reads it
    const roles = atoll()._parts[atoll()._running.indexOf('rolevolumes')];
    Object.defineProperty(roles, 'ringing', {value: true, configurable: true});
    await is('D an alarm rings: the volume\'s', '/1');
    Object.defineProperty(roles, 'ringing', {value: false, configurable: true});

    const powerSave = mode => Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig',
        'org.freedesktop.DBus.Properties', 'Set', new GLib.Variant('(ssv)', ['org.gnome.Mutter.DisplayConfig',
            'PowerSaveMode', new GLib.Variant('i', mode)]), null, Gio.DBusCallFlags.NONE, -1, null, null);
    powerSave(3);
    await sleep(300);
    await is('D the panel off: the volume\'s', '/1');
    powerSave(0);
    await sleep(300);
    await is('D on again: the app\'s', '1/0');

    Main.screenShield.lock(false);
    await until(() => Main.screenShield.locked);
    await is('D on the lock screen: the volume\'s', '/1');
    Main.screenShield.deactivate(false);
    await until(() => !Main.screenShield.locked && Main.sessionMode.currentMode === 'atoll' && inFront(CAMERA));
    // Debian's shell has the extension off while it is locked, Atoll's has it on
    let owner = false;
    const watch = Gio.bus_watch_name(Gio.BusType.SESSION, 'vibeos.Shell', 0, () => (owner = true), () => (owner = false));
    await until(() => owner && atoll()?._running?.includes('volumekeys'));
    Gio.bus_unwatch_name(watch);
    check('D unlocked: the app may ask again', await camera.ask('take') === 'ok');
    await is('D and has them', '1/0');

    const other = await open(OTHER);
    check('E another app is in front', inFront(OTHER));
    await is('E the volume\'s', '/1');
    check('E the one behind is refused', await camera.ask('take') === DENIED);
    other.send('quit');
    await until(() => inFront(CAMERA));
    // GNOME Shell Mobile may show the overview after an app was closed
    Main.overview.hide();
    await until(() => !Main.overview.visible && inFront(CAMERA));
    await is('E the first is back: the volume\'s until it asks', '/1');
    await camera.ask('take');
    await is('E it asked', '1/0');

    check('F it gives them back', await camera.ask('give') === 'ok');
    await is('F the volume\'s', '/1');
    await camera.ask('take');
    await is('F it asked again', '1/0');
    camera.proc.force_exit();
    await until(() => !window(CAMERA));
    await is('F killed: the volume\'s', '/1');

    camera = await open(CAMERA);
    await camera.ask('take');
    await is('G asked', '1/0');
    await Main.extensionManager.disableExtension('shell@atoll');
    await until(() => !atoll()?._running?.length);
    await is('G the extension off: the volume\'s', '/1');
    check('G and nobody can ask', await camera.ask('take') !== 'ok');
}

let started = false;
export function init() {
    // a busy shell can complete its startup before this script is imported; run() then runs from here
    if (!Main.layoutManager._startingUp) {
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            run();
            return GLib.SOURCE_REMOVE;
        });
    }
}

export async function run() {
    if (started)
        return;
    started = true;
    try {
        await test();
    } catch (e) {
        logError(e);
        failures++;
    }
    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
