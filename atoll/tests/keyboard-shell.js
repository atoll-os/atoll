// keyboard-shell.sh's automation script, inside GNOME Shell started with --mode=atoll: with shell@atoll running (and
// shell@vibeos off, its motion.js and claims.js taken out), vibeos.Shell is on the session bus with KeyboardOverlap,
// the method HandleKeyboard (sb) and the signal KeyboardMotion (iixus). A window of an app whose desktop file says
// X-Vibeos-Keyboard=overlay is in front:
//   A  the keyboard opens: KeyboardOverlap becomes what the keys cover of the window, and a KeyboardMotion ends there
//      (to == KeyboardOverlap, the curve 'ease-out-quad')
//   B  the keyboard closes: KeyboardOverlap is 0 again, and a KeyboardMotion ends at or below 0
// Then a window of an app whose desktop file says nothing, which the shell fits above the keys:
//   C  it claims the keys (HandleKeyboard) with them up: it gets its height back and KeyboardOverlap says what is covered
//   D  it gives the claim back: fitted again, KeyboardOverlap 0
//   E  the claim of a caller that leaves the bus ends by itself: fitted again
//   F  claimed before the keys come up: left as it is, and the slide is announced
//   G  X-Vibeos-Keyboard=overlay added to its desktop file while the shell runs is read (no restart)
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
Gio._promisify(Gio.DBusConnection.prototype, 'call');

const window = () => global.display.list_all_windows().find(w => w.title === 'keyboard-overlay');
const PLAIN = 'test.atoll.KeyboardPlain';

function spawnClient(appId) {
    const lines = [];
    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE});
    launcher.setenv('GDK_DEBUG', 'no-portals', true);
    launcher.setenv('GSK_RENDERER', 'cairo', true);
    launcher.setenv('GTK_A11Y', 'none', true);
    const proc = launcher.spawnv(['gjs', '-m', `${DIR}/keyboard-overlay-client.js`, appId]);
    const out = new Gio.DataInputStream({base_stream: proc.get_stdout_pipe()});
    const read = () => out.read_line_async(GLib.PRIORITY_DEFAULT, null, (stream, res) => {
        const [line] = stream.read_line_finish_utf8(res);
        if (line === null)
            return;
        lines.push(line);
        read();
    });
    read();
    return {proc, lines, send: cmd => proc.get_stdin_pipe().write_all(new TextEncoder().encode(`${cmd}\n`), null)};
}

let started = false;
export function init() {
    if (!Main.layoutManager._startingUp) {
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            run().catch(e => {
                logError(e);
                Meta.exit(Meta.ExitCode.ERROR);
            });
            return GLib.SOURCE_REMOVE;
        });
    }
    GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 300, () => {
        if (!started) {
            say('FAIL', 'the startup never completed');
            Meta.exit(Meta.ExitCode.ERROR);
        }
        return GLib.SOURCE_REMOVE;
    });
}

export async function run() {
    if (started)
        return;
    started = true;
    Main.screenShield.deactivate(false);
    await until(() => !Main.screenShield.locked && Main.sessionMode.currentMode === 'atoll', 30000);
    const atoll = () => Main.extensionManager.lookup('shell@atoll')?.stateObj;
    await until(() => atoll()?._started, 30000);
    check('shell@atoll running, shell@vibeos off', atoll()?._running?.includes('keyboardshell') &&
        Main.extensionManager.lookup('shell@vibeos')?.state !== 1);

    new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.applications'}).set_boolean('screen-keyboard-enabled', true);
    // a headless shell with no GPU has animations off, and the keys would jump instead of sliding
    global.force_animations = true;
    // the slides' values are GNOME Shell Mobile's keyboard's (Debian's slides on another curve and geometry): there they
    // are checked, here only that one was announced
    const mobile = !!Meta.Window.prototype.is_alien;
    const call = (member, iface = 'vibeos.Shell') => Gio.DBus.session.call('vibeos.Shell', '/vibeos/Shell', iface, member,
        null, null, Gio.DBusCallFlags.NONE, -1, null);
    let xml = '';
    try {
        xml = (await call('Introspect', 'org.freedesktop.DBus.Introspectable')).deepUnpack()[0];
    } catch (e) {
        say('LOG', `no vibeos.Shell: ${e.message}`);
    }
    const iface = xml ? Gio.DBusNodeInfo.new_for_xml(xml).lookup_interface('vibeos.Shell') : null;
    check('vibeos.Shell has the property KeyboardOverlap (u)', iface?.lookup_property('KeyboardOverlap')?.signature === 'u');
    const signature = args => args?.map(a => a.signature).join('');
    check('vibeos.Shell has the signal KeyboardMotion (iixus)',
        signature(iface?.lookup_signal('KeyboardMotion')?.args) === 'iixus');
    check('vibeos.Shell has the method HandleKeyboard (sb)',
        signature(iface?.lookup_method('HandleKeyboard')?.in_args) === 'sb');

    const overlap = async () => (await Gio.DBus.session.call('vibeos.Shell', '/vibeos/Shell',
        'org.freedesktop.DBus.Properties', 'Get', new GLib.Variant('(ss)', ['vibeos.Shell', 'KeyboardOverlap']), null,
        Gio.DBusCallFlags.NONE, -1, null)).recursiveUnpack()[0];
    const motions = [];
    Gio.DBus.session.signal_subscribe('vibeos.Shell', 'vibeos.Shell', 'KeyboardMotion', '/vibeos/Shell', null,
        Gio.DBusSignalFlags.NONE, (_c, _s, _p, _i, _n, params) => motions.push(params.recursiveUnpack()));

    const client = spawnClient('test.atoll.KeyboardOverlay');
    await until(() => window()?.get_compositor_private()?.mapped && client.lines.includes('client up'), 120000);
    Main.overview.hide();
    window()?.activate(global.get_current_time());
    await until(() => global.display.focus_window === window(), 5000);
    await sleep(1000);
    check('the overlay app is in front', global.display.focus_window === window());
    check('nothing is covered yet', await overlap() === 0);

    const rect = r => ({x: r.x, y: r.y, width: r.width, height: r.height});
    const frame0 = rect(window().get_frame_rect());

    // A
    client.send('focus-bottom');
    await until(() => client.lines.includes('field bottom has the focus'), 10000);
    await sleep(200);
    Main.keyboard.open(Main.layoutManager.primaryIndex);
    await until(() => Main.keyboard.visible, 5000);
    await sleep(1000);
    const keys = Main.keyboard._keyboard;
    const frame = rect(window().get_frame_rect());
    say('LOG', `window before ${JSON.stringify(frame0)} now ${JSON.stringify(frame)}, keys ${keys.height} high at ` +
        `translation ${keys.translation_y}, monitor ${JSON.stringify(Main.layoutManager.keyboardMonitor)}, ` +
        `maximized ${window().maximized_vertically}, drawn ${Main.layoutManager.keyboardBox.visible}`);
    check('A: the window is left as it was (not fitted above the keys, not moved)',
        frame.x === frame0.x && frame.y === frame0.y && frame.width === frame0.width && frame.height === frame0.height,
        `before ${JSON.stringify(frame0)}, now ${JSON.stringify(frame)}`);
    const monitor = Main.layoutManager.keyboardMonitor;
    const covered = Math.max(0, Math.round(frame.y + frame.height - (monitor.y + monitor.height - keys.height)));
    const got = await overlap();
    check('A: the keys cover the window, and KeyboardOverlap says how much', covered > 0 && got === covered,
        `overlap ${got}, expected ${covered}`);
    if (mobile) {
        const m = motions.at(-1);
        // (GNOME Shell Mobile's keyboard slides in on ease-out-quad; VibeOS's own on ease-out-cubic. The first time,
        // the keys are made and grow during the slide, so it is announced again and does not start below the window:
        // F checks that on a later one)
        check('A: a slide, on ease-out-quad, that ends at KeyboardOverlap',
            !!m && m[1] === covered && m[3] > 0 && m[4] === 'ease-out-quad',
            JSON.stringify(motions));
    }

    check('A: a KeyboardMotion was announced', motions.length > 0, `${motions.length}`);

    // B
    motions.length = 0;
    Main.keyboard.close();
    await until(() => !Main.keyboard.visible, 5000);
    await sleep(1000);
    check('B: closed: KeyboardOverlap is 0 again', await overlap() === 0, `${await overlap()}`);
    if (mobile) {
        const m = motions.at(-1);
        check('B: KeyboardMotion ends at or below the window\'s bottom, from what was covered',
            !!m && m[1] <= 0 && m[0] === covered && m[4] === 'ease-in-quad', JSON.stringify(m));
    }

    check('B: a KeyboardMotion was announced', motions.length > 0, `${motions.length}`);
    client.proc.force_exit();
    await until(() => !window(), 10000);

    // the claim and the desktop key need GNOME Shell Mobile's keyboard, which fits a maximized window above the keys
    if (mobile)
        await claims(motions, overlap);

    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}

// a bus connection of the claiming app's own, so that it can leave the bus
function ownBus() {
    return Gio.DBusConnection.new_for_address_sync(Gio.dbus_address_get_for_bus_sync(Gio.BusType.SESSION, null),
        Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, null, null);
}

async function claims(motions, overlap) {
    const client = spawnClient(PLAIN);
    await until(() => window()?.get_compositor_private()?.mapped && client.lines.includes('client up'), 120000);
    Main.overview.hide();
    window()?.activate(global.get_current_time());
    await until(() => global.display.focus_window === window(), 5000);
    await sleep(1000);
    const height = () => window().get_frame_rect().height;
    const full = height();
    const fitted = () => height() < full;
    const open = async () => {
        client.send('focus-bottom');
        await sleep(200);
        Main.keyboard.open(Main.layoutManager.primaryIndex);
        await until(() => Main.keyboard.visible, 5000);
        await sleep(1500);
    };
    const close = async () => {
        Main.keyboard.close();
        await until(() => !Main.keyboard.visible, 5000);
        await sleep(1500);
    };
    let bus = ownBus();
    const claim = async on => {
        try {
            await bus.call('vibeos.Shell', '/vibeos/Shell', 'vibeos.Shell', 'HandleKeyboard',
                new GLib.Variant('(sb)', [PLAIN, on]), null, Gio.DBusCallFlags.NONE, 5000, null);
        } catch (e) {
            say('LOG', `HandleKeyboard: ${e.message}`);
        }
        await sleep(1500);
    };
    const state = async () => `height ${height()} of ${full}, overlap ${await overlap()}`;
    const covering = async () => !fitted() && await overlap() > 0;

    await open();
    check('C: without a claim the window is fitted above the keys, nothing covered',
        fitted() && await overlap() === 0, await state());
    await claim(true);
    check('C: claimed with the keys up: the window has its height back, and KeyboardOverlap says what is covered',
        await covering(), await state());
    await claim(false);
    check('D: given back: fitted again, KeyboardOverlap 0', fitted() && await overlap() === 0, await state());
    await claim(true);
    check('E: claimed again', await covering(), await state());
    bus.close_sync(null);
    await sleep(1500);
    check('E: the caller left the bus: fitted again, KeyboardOverlap 0', fitted() && await overlap() === 0, await state());
    await close();

    bus = ownBus();
    await claim(true);
    motions.length = 0;
    await open();
    check('F: claimed before the keys come up: the window is left as it is', await covering(), await state());
    check('F: the slide is announced, from below the window\'s bottom', motions.at(-1)?.[3] > 0 &&
        motions.at(-1)?.[4] === 'ease-out-quad' && motions.at(-1)?.[0] <= 0, JSON.stringify(motions));
    await close();
    await claim(false);
    bus.close_sync(null);

    const file = GLib.build_filenamev([DIR, 'share', 'applications', `${PLAIN}.desktop`]);
    const [, bytes] = GLib.file_get_contents(file);
    GLib.file_set_contents(file, `${new TextDecoder().decode(bytes)}X-Vibeos-Keyboard=overlay\n`);
    await sleep(3000);
    await open();
    check('G: the key added to the desktop file while the shell runs: the window is left as it is',
        await covering(), await state());
    await close();
    client.proc.force_exit();
}
