// oskfocus.sh's automation script, inside GNOME Shell started with --mode=atoll: a window whose field has the input
// focus and never asks for the keyboard (oskfocus-client.js), and fingers on a virtual touchscreen.
//   A  the keys are away, and nothing but a finger brings them up
//   B  a tap far below the field's caret, which leaves the field its focus: the keys stay away
//   C  a tap on the line of the caret: the keys come up
//   D  put away again and tapped again: up again
import Clutter from 'gi://Clutter';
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

let device = null;
async function tap(x, y) {
    device ??= global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    device.notify_touch_down(GLib.get_monotonic_time(), 0, x, y);
    await sleep(60);
    device.notify_touch_up(GLib.get_monotonic_time(), 0);
    // past the extension's wait for a focus (800 ms) and the keys' slide
    await sleep(1500);
}

const window = () => global.display.list_all_windows().find(w => w.title === 'oskfocus');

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
    GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 150, () => {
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
    check('shell@atoll runs oskfocus', atoll()?._running?.includes('oskfocus'));
    new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.applications'}).set_boolean('screen-keyboard-enabled', true);

    let caret = null;
    Main.inputMethod.connect('cursor-location-changed', (_im, rect) => {
        if (rect.get_height() > 0)
            caret = {x: rect.get_x(), y: rect.get_y(), height: rect.get_height()};
    });
    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.NONE});
    launcher.setenv('GDK_DEBUG', 'no-portals', true);
    launcher.setenv('GSK_RENDERER', 'cairo', true);
    launcher.setenv('GTK_A11Y', 'none', true);
    const proc = launcher.spawnv(['gjs', '-m', `${DIR}/oskfocus-client.js`]);
    await until(() => window()?.get_compositor_private()?.mapped, 60000);
    Main.overview.hide();
    window()?.activate(global.get_current_time());
    await until(() => global.display.focus_window === window() && Main.inputMethod.currentFocus && caret, 10000);
    await sleep(1000);
    Main.keyboard.close();
    await until(() => !Main.keyboard.visible, 5000);
    await sleep(500);
    check('A: the field has the focus and its caret is known, the keys are away',
        !!Main.inputMethod.currentFocus && !!caret && !Main.keyboard.visible,
        `focus ${!!Main.inputMethod.currentFocus}, caret ${JSON.stringify(caret)}, keys ${Main.keyboard.visible}`);
    if (!caret) {
        proc.force_exit();
        Meta.exit(Meta.ExitCode.ERROR);
        return;
    }

    const x = Math.round(caret.x + 200);
    const line = Math.round(caret.y + caret.height / 2);
    await tap(x, line + 500);
    check('B: a tap far below the caret leaves the keys away',
        !!Main.inputMethod.currentFocus && !Main.keyboard.visible, `keys ${Main.keyboard.visible}`);
    await tap(x, line);
    check('C: a tap on the caret\'s line brings the keys up', Main.keyboard.visible);
    Main.keyboard.close();
    await until(() => !Main.keyboard.visible, 5000);
    await sleep(500);
    await tap(x, line);
    check('D: put away and tapped again: up again', Main.keyboard.visible);

    proc.force_exit();
    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
