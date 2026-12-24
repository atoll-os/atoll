// textintercept.sh's automation script, inside a headless GNOME Shell with the on-screen keyboard on: starts
// textintercept-app.js and adds to what it prints
//   STEP has|not|none KEYS   does the input method's focus have the hint INHIBIT_OSK (none: there is no focus), and is
//                            the on-screen keyboard "up" or "away"; "opened": the tap did not bring it, this script did
//   done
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
    const path = GLib.getenv('TEXTINTERCEPT_OUT');
    const lines = () => new TextDecoder().decode(GLib.file_get_contents(path)[1]).split('\n');
    const say = text => {
        const stream = Gio.File.new_for_path(path).append_to(Gio.FileCreateFlags.NONE, null);
        stream.write_all(new TextEncoder().encode(`${text}\n`), null);
        stream.close(null);
    };
    const tell = (step, up = 'up') => {
        const {currentFocus, content_hints: hints} = Main.inputMethod;
        const hint = currentFocus === null ? 'none'
            : (hints & Clutter.InputContentHintFlags.INHIBIT_OSK) !== 0 ? 'has' : 'not';
        say(`${step} ${hint} ${Main.keyboard.visible ? up : 'away'}`);
    };
    const seat = global.stage.context.get_backend().get_default_seat();
    const finger = seat.create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    const keys = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const now = () => GLib.get_monotonic_time();
    new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.applications'}).set_boolean('screen-keyboard-enabled', true);
    await sleep(300);

    const app = Gio.Subprocess.new(
        ['sh', '-c', 'exec gjs -m "$TEXTINTERCEPT_APP" >> "$TEXTINTERCEPT_OUT"'], Gio.SubprocessFlags.NONE);
    for (let i = 0; i < 300 && !lines().includes('ready'); i++)
        await sleep(100);
    Main.overview.hide();
    await sleep(900);

    tell('start');
    const [x, y] = lines().find(line => line.startsWith('entry ')).split(' ').slice(1).map(Number);
    const frame = global.display.focus_window.get_frame_rect();
    finger.notify_touch_down(now(), 0, frame.x + x, frame.y + y);
    await sleep(60);
    finger.notify_touch_up(now(), 0);
    await sleep(1200);
    // GTK asks for the keyboard when the finger lifts (show_input_panel), without a commit after it. mutter-mobile
    // opens it at once, mutter 51.0 with the next commit, and none comes while nothing is typed. What the keyboard does
    // once the entry loses the focus is to be seen with both
    const came = Main.keyboard.visible;
    if (!came) {
        Main.keyboard.open(Main.layoutManager.primaryIndex);
        await sleep(1200);
    }
    tell('entered', came ? 'up' : 'opened');
    app.send_signal(10);
    await sleep(1200);
    tell('left');
    for (const state of [Clutter.KeyState.PRESSED, Clutter.KeyState.RELEASED]) {
        keys.notify_keyval(now(), Clutter.KEY_a, state);
        await sleep(30);
    }
    await sleep(500);
    say('done');
}
