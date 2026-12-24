// texthandle-shell.js: GNOME Shell's automation script for texthandle.sh. Starts texthandle-app.js, taps the text so
// that the cursor gets its handle, and drags that. Slowly, and with time for every step: this is about where the
// handle is, not about how fast it gets there. Adds to what the app prints:
//   drag FINGER HANDLE   x of both after a step along the line
//   edge                 from here on the finger goes back and forth over the edge of the line
//   end HANDLE           x of the handle after the finger is gone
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
    const path = GLib.getenv('TEXTHANDLE_OUT');
    const lines = () => new TextDecoder().decode(GLib.file_get_contents(path)[1]).split('\n');
    const say = text => {
        const stream = Gio.File.new_for_path(path).append_to(Gio.FileCreateFlags.NONE, null);
        stream.write_all(new TextEncoder().encode(`${text}\n`), null);
        stream.close(null);
    };
    const line = () => lines().filter(l => l.startsWith('cursor')).at(-1)?.split(' ')[2];
    // before the app starts: a touchscreen that comes later loses its first touch
    const finger = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    const now = () => GLib.get_monotonic_time();
    const move = async (x, y) => {
        finger.notify_touch_motion(now(), 0, x, y);
        await sleep(80);
    };
    await sleep(300);

    const app = Gio.Subprocess.new(
        ['sh', '-c', 'exec gjs -m "$TEXTHANDLE_APP" >> "$TEXTHANDLE_OUT"'], Gio.SubprocessFlags.NONE);
    for (let i = 0; i < 300 && !lines().includes('ready'); i++)
        await sleep(100);
    Main.overview.hide();
    await sleep(1000);

    // the handle is the one popup of the window before the drag; the magnifier comes with it
    const window = global.display.focus_window;
    const popups = () => global.get_window_actors()
        .filter(a => a.meta_window.get_transient_for() === window && a.width > 1);
    const rtl = GLib.getenv('TEXTHANDLE_TEXT') === 'rtl';
    // the first tap may only give the window the focus
    for (let i = 0; i < 5 && popups().length === 0; i++) {
        finger.notify_touch_down(now(), 0, rtl ? 300 : 100, 60);
        await sleep(60);
        finger.notify_touch_up(now(), 0);
        await sleep(1200);
    }
    const [handle] = popups();
    if (handle) {
        const at = () => handle.x + handle.width / 2;
        const start = at();
        let x = start, y = handle.y + handle.height / 2;
        finger.notify_touch_down(now(), 0, x, y);
        await sleep(200);
        for (let i = 0; i < 36; i++) {
            x += rtl ? -3 : 3;
            await move(x, y);
            say(`drag ${x} ${at()}`);
        }
        const first = line();
        for (let i = 0; i < 60 && line() === first; i++)
            await move(x, ++y);
        say('edge');
        for (let i = 0; i < 10; i++) {
            await move(x, y - 2);
            await move(x, y + 1);
        }
        finger.notify_touch_up(now(), 0);
        await sleep(600);
        say(`end ${at()}`);
    }

    app.force_exit();
    global.context.terminate();
}
