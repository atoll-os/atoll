// textselection-shell.js: GNOME Shell's automation script for textselection.sh. Starts textselection-app.js, taps a
// word twice and then moves the two ends of the selection by their handles. Adds to what the app prints:
//   did STEP     word, end, start, tap (on the handle of the end, without moving) or again (the end once more)
//   lost STEP    there were no two handles for it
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
    const path = GLib.getenv('TEXTSELECTION_OUT');
    const lines = () => new TextDecoder().decode(GLib.file_get_contents(path)[1]).split('\n');
    const say = text => {
        const stream = Gio.File.new_for_path(path).append_to(Gio.FileCreateFlags.NONE, null);
        stream.write_all(new TextEncoder().encode(`${text}\n`), null);
        stream.close(null);
    };
    // before the app starts: a touchscreen that comes later loses its first touch
    const finger = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    const now = () => GLib.get_monotonic_time();
    const tap = async (x, y) => {
        finger.notify_touch_down(now(), 0, x, y);
        await sleep(50);
        finger.notify_touch_up(now(), 0);
    };
    await sleep(300);

    const app = Gio.Subprocess.new(
        ['sh', '-c', 'exec gjs -m "$TEXTSELECTION_APP" >> "$TEXTSELECTION_OUT"'], Gio.SubprocessFlags.NONE);
    for (let i = 0; i < 300 && !lines().includes('ready'); i++)
        await sleep(100);
    Main.overview.hide();
    await sleep(1000);

    // the handles are the narrow popups, the bubble and the magnifier are wider
    const window = global.display.focus_window;
    const handles = () => global.get_window_actors()
        .filter(a => a.visible && a.meta_window.get_transient_for() === window && a.width > 1 && a.width <= 72)
        .sort((a, b) => a.y - b.y || a.x - b.x);
    const drag = async (step, which, dx) => {
        const both = handles();
        if (both.length !== 2) {
            say(`lost ${step}`);
            return;
        }
        const handle = both[which];
        const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
        finger.notify_touch_down(now(), 0, x, y);
        await sleep(200);
        for (let i = 1; dx !== 0 && i <= 20; i++) {
            finger.notify_touch_motion(now(), 0, x + dx * i / 20, y);
            await sleep(30);
        }
        finger.notify_touch_up(now(), 0);
        await sleep(900);
        say(`did ${step}`);
    };

    // the first tap may only give the window the focus; it is on another line
    await tap(100, 500);
    await sleep(1200);
    // the second word of the first line
    await tap(100, 215);
    await sleep(80);
    await tap(100, 215);
    await sleep(900);
    say('did word');
    await drag('end', 1, 60);
    await drag('start', 0, 30);
    await drag('tap', 1, 0);
    await drag('again', 1, 40);

    app.force_exit();
    global.context.terminate();
}
