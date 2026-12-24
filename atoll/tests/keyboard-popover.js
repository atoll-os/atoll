// keyboard-popover.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll at a phone's size. A finger
// opens a popover with a text field (keyboard-popover-client.js), so the on-screen keyboard comes up under it and the
// window makes room. On the way the area the shell gives mutter for popups is not where the popover is:
//   top     the popover is above the area
//   middle  it is partly in it
//   bottom  it is below the area, with the keys over it
// Three times each:
//   A  the popover is still open once the keys are up, whole and above them
//   B  what is typed on the keys arrives
//   C  the keys put away: the popover is open and exactly where it was before
//   D  the keys back: still open, and the next letter arrives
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
async function until(cond, ms = 5000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if (cond())
            return true;
        await sleep(20);
    }
    return cond();
}

const window = () => global.display.list_all_windows().find(w => w.title?.startsWith('popover:'));
const typed = () => window().title.slice('popover:'.length);
// the handles of the field are popups too, of the popover
const popover = () => global.get_window_actors()
    .find(a => a.visible && a.width > 90 && a.meta_window.get_transient_for() === window());
const place = rect => `${rect.x},${rect.y} ${rect.width}x${rect.height}`;
const keyboard = () => Main.keyboard._keyboard;
const settled = () => !keyboard().get_transition('translation-y') &&
    keyboard().translation_y === (Main.keyboard.visible ? 0 : keyboard().height);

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
        await until(() => typed() !== before, 1500);
    };
    // the areas for popups the shell sets, to see that they are what this is about
    let areas = [];
    const setPopupArea = Meta.Window.prototype.set_popup_area;
    Meta.Window.prototype.set_popup_area = function (area) {
        if (area)
            areas.push(area.copy());
        return setPopupArea.call(this, area);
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
    for (const [where, y] of Object.entries(spots)) {
        for (let i = 1; i <= 3; i++) {
            const name = what => `${where} ${i}, ${what}`;
            areas = [];
            await tap(middle, y);
            await until(popover, 3000);
            const before = popover()?.meta_window.get_frame_rect();
            if (!before) {
                check(name('the popover opens'), false);
                continue;
            }
            await until(() => Main.keyboard.visible);
            await until(settled);
            await sleep(500);

            // is this the case it is meant to be?
            const shared = areas.map(area => {
                const [some, both] = before.intersect(area);
                return some ? both.height : 0;
            });
            const met = where === 'middle'
                ? shared.some(height => height > 0 && height < before.height) : shared.includes(0);
            const keys = global.stage.height - keyboard().height;
            const actor = popover();
            const now = actor?.meta_window.get_frame_rect();
            const top = now && now.y + actor.translation_y;
            check(name('A: open with the keys, whole and above them'),
                met && !!now && now.width === before.width && now.height === before.height && now.x === before.x &&
                    top >= 0 && top + now.height <= keys + 1,
                `${place(before)} to ${now ? `${place(now)} moved ${actor.translation_y}` : 'closed'}, keys at ${keys}${
                    met ? '' : `, not the case: ${areas.map(place).join(' | ')}`}`);
            await type('g');
            await type('h');
            check(name('B: the letters arrive'), typed().toLowerCase() === 'gh', typed());

            Main.keyboard.close();
            await until(() => !Main.keyboard.visible && settled());
            await sleep(500);
            const after = popover()?.meta_window.get_frame_rect();
            check(name('C: where it was, without the keys'),
                !!after && after.equal(before) && popover().translation_y === 0, after ? place(after) : 'closed');

            Main.keyboard.open(Main.layoutManager.primaryIndex);
            await until(settled);
            await sleep(500);
            await type('i');
            check(name('D: the keys back, still open'), !!popover() && typed().toLowerCase() === 'ghi', typed());

            // a tap beside it
            await tap(full.x + 15, full.y + 15);
            await until(() => !popover() && !Main.keyboard.visible && settled());
            await sleep(500);
        }
    }

    proc.force_exit();
    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
