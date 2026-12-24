// keyboard-popover.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll at a phone's size. A finger
// opens a popover (keyboard-popover-client.js) at the top, in the middle and at the bottom of a window, three times each.
//
// First without the on-screen keyboard: the test itself sets the area mutter keeps popups in, so that nothing here
// depends on time. The area misses the popover, or has half of it.
//   A  the popover is still open where it was, as large as before, and its button can be tapped
//   B  no area any more: it is exactly where it was
// Then with the keyboard, which a tap on the text field in the popover brings up:
//   C  the popover is whole and above the keys, and what is typed on them arrives
//   D  the keys put away: it is open and exactly where it was
//   E  the keys back: still open, and the next letter arrives
// The shell has no animations without a GPU, and then never sets the area that misses the popover at the top while the
// keys come up. They are forced here, so that the way is the one of a phone.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Mtk from 'gi://Mtk';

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
async function until(cond, ms = 10000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if (cond())
            return true;
        await sleep(20);
    }
    return cond();
}

const window = () => global.display.list_all_windows().find(w => w.title?.startsWith('popover:'));
const taps = () => Number(window().title.split(':')[1]);
const typed = () => window().title.split(':')[2].toLowerCase();
// the handles of the field are popups too, of the popover
const popover = () => global.get_window_actors()
    .find(a => a.visible && a.width > 90 && a.meta_window.get_transient_for() === window());
const rect = () => popover()?.meta_window.get_frame_rect() ?? null;
const place = r => r ? `${r.x},${r.y} ${r.width}x${r.height}` : 'closed';
const keyboard = () => Main.keyboard._keyboard;
const settled = () => !keyboard().get_transition('translation-y') &&
    (Main.keyboard.visible ? keyboard().translation_y === 0 : !Main.layoutManager.keyboardBox.visible);

function findKey(letter, actor = keyboard()._currentPage) {
    if (actor.keyButton)
        return actor._commitString === letter ? actor : null;
    for (const child of actor.get_children()) {
        const key = findKey(letter, child);
        if (key)
            return key;
    }
    return null;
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
}

export async function run() {
    if (started)
        return;
    started = true;
    Main.screenShield.deactivate(false);
    await until(() => !Main.screenShield.locked && Main.sessionMode.currentMode === 'atoll', 30000);
    new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.applications'}).set_boolean('screen-keyboard-enabled', true);
    global.force_animations = true;
    const finger = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    const tap = async (x, y) => {
        finger.notify_touch_down(GLib.get_monotonic_time(), 0, x, y);
        await sleep(60);
        finger.notify_touch_up(GLib.get_monotonic_time(), 0);
        await sleep(60);
    };
    const type = async letter => {
        const before = typed();
        const key = findKey(letter) ?? findKey(letter.toUpperCase());
        if (!key)
            return;
        const [x, y] = key.get_transformed_position();
        const [width, height] = key.get_transformed_size();
        await tap(x + width / 2, y + height / 2);
        await until(() => typed() !== before);
    };
    await tap(1, 1);
    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.NONE});
    for (const [name, value] of [['GDK_DEBUG', 'no-portals'], ['GSK_RENDERER', 'cairo'], ['GTK_A11Y', 'none']])
        launcher.setenv(name, value, true);
    const proc = launcher.spawnv(['gjs', '-m', `${DIR}/keyboard-popover-client.js`]);
    await until(() => window()?.get_compositor_private()?.mapped, 30000);
    Main.overview.hide();
    window().activate(global.get_current_time());
    await until(() => global.display.focus_window === window() && !Main.overview.visible, 10000);
    await sleep(1000);

    const full = window().get_frame_rect();
    const middle = full.x + full.width / 2;
    const spots = {top: full.y + 57, middle: full.y + 200, bottom: full.y + full.height - 137};
    // opens the popover at y; where it is once it has its place, which is under its button
    const open = async y => {
        await tap(middle, y);
        let last = null;
        await until(() => {
            const now = rect();
            const rests = now && last?.equal(now) && Math.abs(now.x + now.width / 2 - middle) <= 2;
            last = now;
            return rests;
        });
        return rect();
    };
    const close = async () => {
        await tap(full.x + 15, full.y + 15);
        await until(() => !popover() && !Main.keyboard.visible && settled());
    };
    const band = (y1, y2) => new Mtk.Rectangle({x: full.x, y: y1, width: full.width, height: y2 - y1});

    for (const [where, y] of Object.entries(spots)) {
        for (let i = 1; i <= 3; i++) {
            for (const what of ['missed', 'half in it']) {
                const name = `${where} ${i}, ${what}`;
                const before = await open(y);
                if (!before || Main.keyboard.visible) {
                    check(`${name}: the popover opens, without the keys`, false, place(before));
                    await close();
                    continue;
                }
                // The popover has no place in the area on the other side of its button either, so it does not move
                const end = full.y + full.height;
                let area = band(before.y + before.height / 2, end);
                if (what === 'missed') {
                    area = where === 'bottom'
                        ? band(full.y, before.y - 400) : band(before.y + before.height + 200, end);
                }
                window().set_popup_area(area);
                // By the answer to the first tap the client has seen its new place, and the second one finds the
                // popover closed if that made it close
                for (const count of [1, 2]) {
                    if (popover())
                        await tap(before.x + 30, before.y + before.height / 2);
                    await until(() => !popover() || taps() === count);
                }
                check(`${name}, A: open and as large`, taps() === 2 && !!rect()?.equal(before),
                    `${place(before)} to ${place(rect())}, area ${place(area)}, ${taps()} taps`);
                window().set_popup_area(null);
                await until(() => !popover() || rect().equal(before));
                check(`${name}, B: no area, where it was`, !!rect()?.equal(before), place(rect()));
                await close();
            }
        }
    }

    for (const [where, y] of Object.entries(spots)) {
        for (let i = 1; i <= 3; i++) {
            const before = await open(y);
            if (!before || Main.keyboard.visible) {
                check(`${where} ${i}, the popover opens, without the keys`, false, place(before));
                await close();
                continue;
            }
            await tap(before.x + before.width * 0.7, before.y + before.height / 2);
            await until(() => Main.keyboard.visible);
            await until(settled);
            const keys = global.stage.height - keyboard().height;
            const top = () => rect().y + popover().translation_y;
            const fits = () => !!popover() && rect().width === before.width && rect().height === before.height &&
                rect().x === before.x && top() >= 0 && top() + before.height <= keys + 1;
            await until(() => !popover() || fits());
            await type('g');
            await type('h');
            check(`${where} ${i}, C: whole and above the keys, the letters arrive`, fits() && typed() === 'gh',
                `${place(before)} to ${place(rect())}, keys at ${keys}, "${typed()}"`);

            Main.keyboard.close();
            await until(() => !Main.keyboard.visible && settled());
            const back = () => !!rect()?.equal(before) && popover().translation_y === 0;
            await until(() => !popover() || back());
            check(`${where} ${i}, D: where it was, without the keys`, back(), place(rect()));

            Main.keyboard.open(Main.layoutManager.primaryIndex);
            await until(() => Main.keyboard.visible && settled());
            await type('i');
            check(`${where} ${i}, E: the keys back, still open`, !!popover() && typed() === 'ghi', `"${typed()}"`);
            await close();
        }
    }

    proc.force_exit();
    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
