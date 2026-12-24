// textselection-room-shell.js: GNOME Shell's automation script for the cases of textselection.sh with no room below the
// text. Starts textselection-room-app.js and takes the handles with a finger. Each time all of both has to be on the
// screen, and none of it under the keyboard. Adds to what the app prints:
//   good WHAT, bad WHAT: WHY
//   done
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// what is seen of a handle, inside its padding
const PADDING = [20, 24];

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
    const [which, rtl] = GLib.getenv('TEXTSELECTION_CASE').split('-');
    const lines = () => new TextDecoder().decode(GLib.file_get_contents(path)[1]).split('\n');
    const say = text => {
        const stream = Gio.File.new_for_path(path).append_to(Gio.FileCreateFlags.NONE, null);
        stream.write_all(new TextEncoder().encode(`${text}\n`), null);
        stream.close(null);
    };
    const check = (what, ...wrong) => {
        const why = wrong.filter(Boolean).join(', ');
        say(why ? `bad ${what}: ${why}` : `good ${what}`);
    };
    const picture = async name => {
        const dir = GLib.getenv('TEXTSELECTION_PICTURES');
        if (!dir)
            return;
        const file = Gio.File.new_for_path(`${dir}/${which}${rtl ?? ''}-${name}.png`);
        const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
        const shot = new Shell.Screenshot();
        await new Promise(resolve => shot.screenshot(false, stream, (_shot, result) => {
            shot.screenshot_finish(result);
            resolve();
        }));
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
    if (which === 'keyboard')
        new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.applications'}).set_boolean('screen-keyboard-enabled', true);
    else
        // a touch would bring the keyboard, and the window is moved up for it
        Main.keyboard._lastDeviceIsTouchscreen = () => false;
    await sleep(300);

    const app = Gio.Subprocess.new(
        ['sh', '-c', 'exec gjs -m "$TEXTSELECTION_APP" >> "$TEXTSELECTION_OUT"'], Gio.SubprocessFlags.NONE);
    for (let i = 0; i < 200 && !lines().includes('ready'); i++)
        await sleep(100);
    Main.overview.hide();
    await sleep(900);

    const window = global.display.focus_window;
    const keyboard = () => Main.keyboard._keyboard;
    // the last place the app gave for a line, as x, y and width on the screen
    const line = number => {
        const [x, y, width] = lines().filter(text => text.startsWith(`line ${number} `)).at(-1).split(' ').slice(2).map(Number);
        const frame = window.get_frame_rect();
        return [frame.x + x, frame.y + y, width];
    };
    const selection = () => lines().filter(text => text.startsWith('sel ')).at(-1)?.split(' ').slice(1).map(Number) ?? [0, 0];
    const popups = () => global.get_window_actors()
        .filter(actor => actor.visible && actor.meta_window.get_transient_for() === window && actor.width > 1);
    // the handles are the narrow popups; the one of the start of the selection first
    const handles = () => popups().filter(actor => actor.width <= 72).map(actor => ({
        x: actor.x + PADDING[0],
        y: actor.y + actor.translation_y + PADDING[1],
        width: actor.width - 2 * PADDING[0],
        height: actor.height - 2 * PADDING[1],
    })).sort((a, b) => Math.abs(a.y - b.y) > 40 ? a.y - b.y : rtl ? b.x - a.x : a.x - b.x);
    const bottom = () => keyboard()?.visible ? global.stage.height - keyboard().height : global.stage.height;
    const cut = handle => {
        const under = handle.y + handle.height - bottom(), left = -handle.x, right = handle.x + handle.width - global.stage.width;
        const worst = Math.round(Math.max(under, left, right));
        return worst > 0 && `${worst} px of a handle are not to be seen`;
    };
    // the tips are at the ends of the selection, the handles outside of it, or as near as the edge of the screen lets them
    const away = ({x, width}, index) => {
        const tip = window.get_frame_rect().x +
            Number(lines().filter(text => text.startsWith('ends ')).at(-1).split(' ')[index + 1]);
        const place = Math.min(Math.max((index === 0) === !rtl ? tip - width : tip, 0), global.stage.width - width);
        return Math.abs(x - place) > 4 && `the handle of the ${index ? 'end' : 'start'} is ${Math.round(x - place)} px away`;
    };
    // the bubble is wide, and not to be over a handle
    const covered = () => {
        const bubble = popups().find(actor => actor.width > 72);
        if (!bubble)
            return 'no bubble';
        // its arrow and shadow may reach further than what is seen of it
        const [top, end] = [bubble.y + 14, bubble.y + bubble.height - 14];
        return handles().some(({y, height}) => y + height > top && y < end) && 'the bubble is over a handle';
    };
    const both = (what, ...wrong) => {
        const found = handles();
        check(what, found.length !== 2 && `${found.length} handles`, ...found.map(cut), ...found.length === 2 ? found.map(away) : [], ...wrong);
    };

    // how often a handle goes to the other side of its line during a drag
    const drag = async (what, index, dx, dy, expected, sides = 0) => {
        const from = selection();
        const handle = handles()[index];
        if (!handle) {
            check(what, 'no handle');
            return;
        }
        const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
        const seen = [];
        const id = global.stage.connect('after-paint', () => {
            const at = handles()[index];
            if (at && seen.at(-1) !== at.y)
                seen.push(at.y);
        });
        finger.notify_touch_down(now(), 0, x, y);
        await sleep(200);
        for (let i = 1; i <= 20; i++) {
            finger.notify_touch_motion(now(), 0, x + dx * i / 20, y + dy * i / 20);
            await sleep(25);
        }
        await picture(what.replaceAll(' ', '-'));
        finger.notify_touch_up(now(), 0);
        global.stage.disconnect(id);
        await sleep(800);
        const to = selection();
        both(what, !expected(from, to) && `the selection went from ${from} to ${to}`,
            sides >= 0 && seen.length - 1 > sides && `the handle jumped: ${seen.map(Math.round)}`);
    };
    const start = rtl ? -1 : 1;
    const further = ([a, b], [c, d]) => a === c && d > b && d < b + 9;
    const later = ([a, b], [c, d]) => b === d && c > a && c < a + 9;

    const last = which === 'view' ? 2 : 0;
    // the word at the left edge of a text from the left to the right, or the one at the right edge
    const word = async number => {
        const [x, y, width] = line(number);
        const at = rtl ? x + width - width / 8 : x + width / 8;
        await tap(at, y);
        await sleep(80);
        await tap(at, y);
        await sleep(900);
    };
    {
        const [x, y, width] = line(last);
        await tap(x + width / 2, y);
        await sleep(1500);
    }
    if (which === 'keyboard')
        check('keyboard', !keyboard()?.visible && 'it is not there');
    {
        const found = handles();
        check('cursor', found.length !== 1 && `${found.length} handles`, ...found.map(cut));
        await picture('cursor');
    }
    await sleep(500);
    await word(last);
    both('word', selection()[1] - selection()[0] !== 4 && `selected ${selection()}`);
    await picture('word');
    await drag('end', 1, 60 * start, 0, further);
    await drag('start', 0, 30 * start, 0, later);
    await drag('again', 1, 40 * start, 0, further);
    const end = handles()[1];
    if (end)
        await tap(end.x + end.width / 2, end.y + end.height / 2);
    await sleep(900);
    both('bubble', covered());
    await picture('bubble');

    if (which === 'keyboard') {
        // the bubble and the selection stay while the keys go and come
        keyboard().close();
        await sleep(900);
        both('closed', covered());
        await picture('closed');
        keyboard().open();
        await sleep(1200);
        both('opened', covered());
        await picture('opened');
        await drag('opened end', 1, 40 * start, 0, further);
    }
    if (which === 'view') {
        // from the first line, which has room below, to the last one, and back
        // a tap on the text takes the bubble away, which is over that line
        const [x, y, width] = line(2);
        await tap(x + width * (rtl ? 1 : 7) / 8, y);
        await sleep(900);
        await word(0);
        await picture('first');
        both('first line', `${selection()}` !== '0,4' && `selected ${selection()}`, handles().some(({y}) => y < line(0)[1]) && 'a handle is above the line');
        const down = line(2)[1] - line(0)[1];
        await drag('down', 1, 0, down, ([a], [c, d]) => a === c && d > 40, 3);
        both('down, sides', handles()[0]?.y < line(0)[1] && 'the start is above', handles()[1]?.y > line(2)[1] && 'the end is below');
        await drag('up', 1, 0, -down, ([a], [c, d]) => a === c && d < 20, 3);
    }
    say('done');
    app.force_exit();
    global.context.terminate();
}
