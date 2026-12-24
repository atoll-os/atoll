// vte-touch-shell.js: GNOME Shell's automation script for vte-touch.sh. Starts vte-touch-app.js and puts a finger on
// it: a long press at 200, 200, a tap that closes the menu, and a drag downwards.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const sleep = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

// GNOME Shell connects to the end of its start only once this file is loaded. If the start was faster, it never calls run()
export function init() {
    if (!Main.layoutManager._startingUp)
        run().catch(logError).finally(() => global.context.terminate());
}

export async function run() {
    const out = GLib.getenv('VTE_TOUCH_OUT');
    const ready = () => new TextDecoder().decode(GLib.file_get_contents(out)[1]).includes('ready');
    // before the app starts: a touchscreen that comes later loses its first touch
    const finger = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    const now = () => GLib.get_monotonic_time();
    await sleep(300);

    const app = Gio.Subprocess.new(
        ['sh', '-c', 'exec gjs -m "$VTE_TOUCH_APP" >> "$VTE_TOUCH_OUT"'], Gio.SubprocessFlags.NONE);
    for (let i = 0; i < 300 && !ready(); i++)
        await sleep(100);
    Main.overview.hide();
    await sleep(1000);

    finger.notify_touch_down(now(), 0, 200, 200);
    await sleep(1200);
    finger.notify_touch_up(now(), 0);
    await sleep(800);
    finger.notify_touch_down(now(), 0, 350, 600);
    await sleep(60);
    finger.notify_touch_up(now(), 0);
    await sleep(800);

    finger.notify_touch_down(now(), 0, 200, 200);
    for (let y = 200; y <= 500; y += 20) {
        await sleep(16);
        finger.notify_touch_motion(now(), 0, 200, y);
    }
    finger.notify_touch_up(now(), 0);
    await sleep(1000);

    app.force_exit();
    global.context.terminate();
}
