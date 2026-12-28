// oskfocus.sh's automation script, inside GNOME Shell started with --mode=atoll: a window whose field has the input
// focus and never asks for the keyboard (oskfocus-client.js), and fingers on a virtual touchscreen.
//   A  the keys are away, and nothing but a finger brings them up
//   B  a tap far below the field's caret, which leaves the field its focus: the keys stay away
//   C  a tap on the line of the caret: the keys come up
//   D  put away again and tapped again: up again
//   E  swiped down: gone once the slide is over, and a tap brings the keys back at once
//   F  swiped down a little and back up: they stay, and a close after that is not held
// Then a finger is down and the field loses its focus, so that the keyboard's close is held:
//   G  the field has the focus again before the finger lifts: the keys stay
//   H  the same, and the lift never comes: the keys stay
//   I  the field does not get it back: the keys go with the lift
//   J  put away with the finger down, and the focus lost and back after it: the keys go
//   K  the overview opens, whose search has a focus of its own: the keys go
//   L  a swipe home that is given up, and an app that is slow to take its focus back: the keys stay
// Then the focus is lost, the keys are away, and a tap far below the field makes the app focus something:
//   M  what is typed anywhere in its window, for a search entry (the hint INHIBIT_OSK): the keys stay away
//   N  the same with a GTK that does not give the hint, for an entry that cannot be seen: they stay away
//   O  the field: the keys come up
//   P  after M or N the field gets it, and the focus is never gone between: the keys come up
//   Q  from the field to M's focus: the keys go; and back to the field before the finger lifts: they stay
// And the app is faster than the shell: it has a touch at once, the stage has it with the next frame (atoll-os/priel#57).
// The close for the lost focus is made in between, by an event filter, so that it comes in that order every time:
//   R  ten taps and ten swipes: the keys and the window stay as they are until the finger lifts, and then the keys go
//   S  the same with a second finger that comes down as the first one lifts: until that one lifts
//   T  the lift never comes: the keys go nonetheless
//   U  the finger is on a dialog of the shell, which has the stage's grab: no close after it is held
//   V  the shell takes that grab after the finger came down and before the stage has it: the same
// E, F and L with GNOME Shell Mobile only, whose keyboard can be swiped away, as can its apps
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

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

// a finger from above the keys down by the ways given (px), one after the other
async function swipe(x, y, ...ways) {
    device.notify_touch_down(GLib.get_monotonic_time(), 0, x, y);
    let at = y;
    for (const way of ways) {
        for (let i = 0; i < 12; i++) {
            await sleep(16);
            at += way / 12;
            device.notify_touch_motion(GLib.get_monotonic_time(), 0, x, at);
        }
    }
    device.notify_touch_up(GLib.get_monotonic_time(), 0);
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
    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDIN_PIPE});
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

    const keyboard = Main.keyboard._keyboard;
    if (keyboard?._panGesture) {
        const monitor = Main.layoutManager.keyboardMonitor;
        const above = monitor.y + monitor.height - keyboard.height - 60;
        await swipe(monitor.x + monitor.width / 2, above, keyboard.height);
        // the slide takes 450 ms at most, the held close 2000
        await sleep(900);
        check('E: swiped down, the keys are away', !Main.keyboard.visible);
        await tap(x, line);
        check('E: and a tap brings them back', Main.keyboard.visible && keyboard.translation_y === 0,
            `${keyboard.translation_y} px down`);

        await swipe(monitor.x + monitor.width / 2, above, 200, -250);
        await sleep(900);
        check('F: swiped down and back up, the keys stay', Main.keyboard.visible && keyboard.translation_y === 0,
            `${keyboard.translation_y} px down`);
        Main.keyboard.close();
        await sleep(900);
        check('F: a close after that is not held', !Main.keyboard.visible);
    }

    const LOSE = 10, GET = 12, STOP = 19, CONT = 18;
    const focused = () => !!Main.inputMethod.currentFocus;
    const held = () => !!Main.keyboard._keyboard?.__vibeosCloseHeld;
    // the keys up and settled, then a finger far below the caret
    const press = async () => {
        if (!focused())
            proc.send_signal(GET);
        await until(focused, 5000);
        if (!Main.keyboard.visible)
            await tap(x, line);
        await sleep(300);
        device.notify_touch_down(GLib.get_monotonic_time(), 0, x, line + 500);
        await sleep(100);
        return Main.keyboard.visible;
    };
    const lift = () => device.notify_touch_up(GLib.get_monotonic_time(), 0);
    const lose = async () => {
        proc.send_signal(LOSE);
        return await until(() => !focused() && held(), 5000);
    };
    const get = async () => {
        proc.send_signal(GET);
        return await until(focused, 1500);
    };
    const was = (...steps) => steps.every(Boolean) ? '' : `the steps before went wrong: ${steps}`;
    const keys = (name, up, ...steps) =>
        check(name, Main.keyboard.visible === up && steps.every(Boolean), was(...steps));

    let steps = [await press(), await lose(), await get()];
    lift();
    await sleep(900);
    keys('G: the focus lost and back under a finger: the keys stay', true, ...steps);

    steps = [await press(), await lose(), await get()];
    await sleep(2300);
    keys('H: also when the lift never comes', true, ...steps);
    lift();
    await sleep(900);

    steps = [await press(), await lose()];
    lift();
    await sleep(900);
    keys('I: the focus lost for good: the keys go', false, ...steps);

    steps = [await press()];
    Main.keyboard.close();
    steps.push(held(), await lose());
    // the shell's own close for the lost focus comes 50 ms after it
    await sleep(200);
    steps.push(await get());
    lift();
    await sleep(900);
    keys('J: put away under a finger: the keys go, whatever the focus does', false, ...steps);

    steps = [await press(), await lose()];
    Main.overview.show();
    steps.push(await until(() => focused() && Main.overview._shownState === 'SHOWN', 5000));
    lift();
    await sleep(900);
    keys('K: the overview\'s search has the focus: the keys go', false, ...steps);
    Main.overview.hide();
    await until(() => !Main.overview.visible, 5000);
    await sleep(500);

    if (keyboard?._panGesture) {
        steps = [await press()];
        lift();
        await sleep(900);
        steps.push(Main.keyboard.visible);
        const {width, height} = global.stage;
        // the app stands still from the swipe until 300 ms after it, as a slow one: the shell takes the focus for
        // lost 50 ms after it did not come back
        proc.send_signal(STOP);
        await swipe(width / 2, height - 2, -0.2 * height, 0.2 * height);
        steps.push(await until(() => !focused() && held(), 3000));
        await sleep(300);
        proc.send_signal(CONT);
        steps.push(await until(focused, 1500));
        await sleep(2500);
        keys('L: a swipe home given up, the app slow: the keys stay', true, ...steps);
    }

    // a tap that the app answers by a change of what has the input method's focus
    const has = what => proc.get_stdin_pipe().write_all(`${what}\n`, null);
    const answer = async what => {
        device.notify_touch_down(GLib.get_monotonic_time(), 0, x, line + 500);
        await sleep(60);
        device.notify_touch_up(GLib.get_monotonic_time(), 0);
        await sleep(20);
        has(what);
        await sleep(1500);
    };
    const away = async () => {
        Main.keyboard.close();
        return await until(() => !Main.keyboard.visible, 3000);
    };
    const nothing = async () => {
        proc.send_signal(LOSE);
        return await until(() => !focused(), 3000) && await away();
    };

    steps = [await nothing()];
    await answer('intercepted');
    steps.push(focused());
    keys('M: a tap, and typed keys are intercepted: the keys stay away', false, ...steps);
    steps = [await away()];
    await answer('field');
    keys('P: from M to the field: the keys come up', true, ...steps);

    steps = [await nothing()];
    await answer('unseen');
    steps.push(focused());
    keys('N: the same for an entry that cannot be seen: the keys stay away', false, ...steps);
    steps = [await away()];
    await answer('field');
    keys('P: from N to the field: the keys come up', true, ...steps);

    steps = [await nothing()];
    await answer('field');
    keys('O: a tap, and the app focuses the field: the keys come up', true, ...steps);

    steps = [await press()];
    has('intercepted');
    steps.push(await until(held, 1500));
    lift();
    await sleep(900);
    keys('Q: from the field to intercepted keys: the keys go', false, ...steps);
    has('field');
    await sleep(100);
    steps = [await press()];
    has('intercepted');
    steps.push(await until(held, 1500));
    has('field');
    await sleep(200);
    lift();
    await sleep(900);
    keys('Q: and back before the finger lifts: the keys stay', true, ...steps);

    // the app's answer, before the stage has the touch that comes down
    let answers = false;
    let arrived = null;
    const filter = Clutter.Event.add_filter(null, event => {
        if (answers && event.type() === Clutter.EventType.TOUCH_BEGIN) {
            answers = false;
            proc.send_signal(LOSE);
            Main.keyboard.close();
        }
        if (arrived && event.type() === Clutter.EventType.TOUCH_BEGIN) {
            arrived();
            arrived = null;
        }
        return Clutter.EVENT_PROPAGATE;
    });
    const rect = () => {
        const {x: left, y: top, width, height} = window().get_frame_rect();
        return [left, top, width, height].join();
    };
    const down = (slot = 0) => device.notify_touch_down(GLib.get_monotonic_time(), slot, x + 60 * slot, line + 300);
    const up = (slot = 0) => device.notify_touch_up(GLib.get_monotonic_time(), slot);
    // the keys up and the window at rest above them
    const ready = async () => {
        if (!focused())
            proc.send_signal(GET);
        await until(focused, 5000);
        if (!Main.keyboard.visible)
            await tap(x, line);
        await sleep(300);
        return Main.keyboard.visible;
    };
    const gone = () => until(() => !Main.keyboard.visible, 1000);

    for (const kind of ['tap', 'swipe']) {
        const wrong = [];
        for (let i = 1; i <= 10; i++) {
            const isReady = await ready();
            const before = rect();
            answers = true;
            down();
            for (let step = 1; step <= (kind === 'tap' ? 4 : 15); step++) {
                await sleep(16);
                if (kind === 'swipe')
                    device.notify_touch_motion(GLib.get_monotonic_time(), 0, x - 12 * step, line + 300);
            }
            const stayed = Main.keyboard.visible && rect() === before;
            up();
            if (!isReady || !stayed || !await gone())
                wrong.push(`${i} (${isReady ? stayed ? 'the keys stay' : 'closed under the finger' : 'no keys'})`);
        }
        check(`R: ten ${kind}s, the app faster than the shell: the keys go with the lift`, !wrong.length,
            wrong.join(', '));
    }

    steps = [await ready()];
    const before = rect();
    answers = true;
    down(0);
    await sleep(100);
    up(0);
    down(1);
    await sleep(400);
    steps.push(Main.keyboard.visible, rect() === before);
    up(1);
    await gone();
    keys('S: a second finger as the first lifts: the keys go with the second', false, ...steps);

    steps = [await ready()];
    answers = true;
    down();
    await sleep(500);
    steps.push(Main.keyboard.visible);
    await sleep(2000);
    keys('T: the lift never comes: the keys go nonetheless', false, ...steps);
    up();

    // GNOME's own keyboard goes 300 ms after its close, so whether that is held is asked for itself
    for (const [name, when] of [
        ['U: after a touch with the stage grabbed', 'before'],
        ['V: after a touch with a grab before the stage had it', 'after'],
    ]) {
        const dialog = new St.Widget({reactive: true, width: 40, height: 40});
        Main.uiGroup.add_child(dialog);
        let grab = null;
        const take = () => {
            grab = global.stage.grab(dialog);
        };
        if (when === 'before')
            take();
        else
            arrived = take;
        down();
        await until(() => grab, 2000);
        await sleep(100);
        up();
        await sleep(100);
        grab?.dismiss();
        dialog.destroy();
        // a grab can take the focus, and the keys with it
        await sleep(500);
        steps = [grab, await ready()];
        Main.keyboard.close();
        steps.push(!held(), await gone());
        keys(`${name}, a close is not held`, false, ...steps);
    }
    Clutter.Event.remove_filter(filter);

    proc.force_exit();
    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
