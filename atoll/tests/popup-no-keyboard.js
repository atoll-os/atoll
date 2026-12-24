// popup-no-keyboard.sh's automation script, inside GNOME Shell started with --mode=atoll: a window with a menu button
// (popup-no-keyboard-client.js), a finger on a virtual touchscreen and a mouse. On a phone the seat's keyboard is the
// on-screen keyboard's own virtual one, as long as nothing else is one; with a mouse the shell puts that away. POPUP_MODE is
//   never  the mouse was there first: the seat never had a keyboard
//   gone   the mouse comes later: the seat had one
// In both a tap opens the menu, and the shell is still there after it.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import System from 'system';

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

const window = () => global.display.list_all_windows().find(w => w.title === 'popup-no-keyboard');
const popup = () => global.get_window_actors()
    .some(actor => actor.visible && window() && actor.meta_window.get_transient_for() === window());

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
}

export async function run() {
    if (started)
        return;
    started = true;
    Main.screenShield.deactivate(false);
    await until(() => !Main.screenShield.locked && Main.sessionMode.currentMode === 'atoll', 30000);
    const seat = global.stage.context.get_backend().get_default_seat();
    const now = () => GLib.get_monotonic_time();
    const finger = seat.create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    const tap = async (x, y) => {
        finger.notify_touch_down(now(), 0, x, y);
        await sleep(60);
        finger.notify_touch_up(now(), 0);
    };
    let mouse = null;
    const plug = async () => {
        mouse = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        mouse.notify_absolute_motion(now(), 5, 5);
        await sleep(300);
    };
    const keyboards = () => seat.list_devices()
        .filter(device => device.get_device_type() === Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const mode = GLib.getenv('POPUP_MODE');
    if (mode === 'never')
        await plug();
    // the touchscreen is on the seat before GTK looks at it
    await tap(1, 1);
    await sleep(300);
    if (mode === 'never')
        check('the seat has no keyboard', !keyboards().length);
    else
        check('the seat has the on-screen keyboard\'s', await until(() => keyboards().length === 1, 5000));

    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.NONE});
    for (const [name, value] of [['GDK_DEBUG', 'no-portals'], ['GSK_RENDERER', 'cairo'], ['GTK_A11Y', 'none']])
        launcher.setenv(name, value, true);
    const proc = launcher.spawnv(['gjs', '-m', `${DIR}/popup-no-keyboard-client.js`]);
    await until(() => window()?.get_compositor_private()?.mapped, 30000);
    Main.overview.hide();
    window()?.activate(global.get_current_time());
    await until(() => global.display.focus_window === window() && !Main.overview.visible, 10000);
    await sleep(1000);

    if (mode === 'gone') {
        await plug();
        // the device goes with the last reference to it
        System.gc();
        await until(() => !keyboards().length, 5000);
        await sleep(300);
    }
    check('the window is there, and no keyboard', global.display.focus_window === window() && !keyboards().length,
        `${keyboards().length}`);

    const rect = window().get_frame_rect();
    await tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
    check('a tap opens the menu', await until(popup, 5000));

    proc.force_exit();
    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
