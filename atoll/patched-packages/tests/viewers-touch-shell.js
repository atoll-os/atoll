// viewers-touch-shell.js: GNOME Shell's automation script for viewers-touch.sh. For each case it opens the first of two
// pictures in Loupe and puts a finger on the image, which shows the controls; once they are gone, or on their way, it
// puts a finger on the place of the trash button, twice. Writes down after each tap whether the picture is still there.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// name, fullscreen, ms from showing the controls to the tap (Loupe fades them out from 3000 to 4000), ms the finger stays
// (they are back after 200; from 500 on it is a long press, which opens the menu of the picture)
const CASES = [
    ['window', false, 5000, 60],
    ['fullscreen', true, 5000, 60],
    ['fading', false, 3500, 60],
    ['held', false, 5000, 350],
];
// the middle of the trash button: from the left, and from the bottom of the window
const TRASH_X = 195;
const TRASH_Y = 41;

const sleep = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));
const windows = () => global.display.list_all_windows();

async function until(condition) {
    for (let i = 0; i < 200 && !condition(); i++)
        await sleep(100);
    return condition();
}

function say(text) {
    const stream = Gio.File.new_for_path(GLib.getenv('TOUCH_OUT')).append_to(Gio.FileCreateFlags.NONE, null);
    stream.write_all(new TextEncoder().encode(`${text}\n`), null);
    stream.close(null);
}

// GNOME Shell connects to the end of its start only once this file is loaded. If the start was faster, it never calls run()
export function init() {
    if (!Main.layoutManager._startingUp)
        run().catch(logError).finally(() => global.context.terminate());
}

export async function run() {
    // before the app starts: a touchscreen that comes later loses its first touch
    const finger = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    const now = () => GLib.get_monotonic_time();
    const tap = async (x, y, ms = 60) => {
        finger.notify_touch_down(now(), 0, x, y);
        await sleep(ms);
        finger.notify_touch_up(now(), 0);
    };
    Main.overview.hide();
    await sleep(1000);

    for (const [name, fullscreen, wait, hold] of CASES) {
        const picture = `${GLib.getenv('HOME')}/${name}/1.png`;
        const there = () => GLib.file_test(picture, GLib.FileTest.EXISTS) ? 'there' : 'gone';
        const app = Gio.Subprocess.new(['loupe', picture], Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
        if (!await until(() => windows().length > 0)) {
            say(`${name} no window`);
            continue;
        }
        await sleep(800);
        if (fullscreen)
            windows()[0].make_fullscreen();
        else
            windows()[0].maximize();
        await sleep(800);
        const {x, y, width, height} = windows()[0].get_frame_rect();
        const start = now();
        await tap(x + width / 2, y + height / 2);
        await sleep(wait - (now() - start) / 1000);
        await tap(x + TRASH_X, y + height - TRASH_Y, hold);
        await sleep(1000);
        const first = there();
        await tap(x + TRASH_X, y + height - TRASH_Y);
        await sleep(1000);
        say(`${name} ${first} ${there()}`);
        app.force_exit();
        await until(() => windows().length === 0);
    }
    global.context.terminate();
}
