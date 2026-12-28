// cellbroadcast.sh's second automation script: can all of a long warning be read, at the size of a phone and on its side,
// with the text at 100 % and 150 %? On the lock screen with a finger, then as a banner and in the list it opens.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const say = (...a) => console.log(['TEST', ...a].join(' '));
let failures = 0;
function check(name, ok, detail = '') {
    say(ok ? 'PASS' : 'FAIL', name, ok ? '' : detail);
    if (!ok)
        failures++;
}
const sleep = ms => new Promise(resolve => GLib.timeout_add_once(GLib.PRIORITY_DEFAULT, ms, resolve));
async function until(cond, ms) {
    const end = Date.now() + ms;
    while (Date.now() < end && !cond())
        await sleep(50);
    return cond();
}

let started = false;
export function init() {
    if (!Main.layoutManager._startingUp)
        GLib.idle_add_once(GLib.PRIORITY_DEFAULT, () => run());
    GLib.timeout_add_seconds_once(GLib.PRIORITY_DEFAULT, 100, () => {
        say('FAIL', 'the test did not end');
        Meta.exit(Meta.ExitCode.ERROR);
    });
}

const PART = 'Großbrand am Hafen, giftiger Rauch zieht über die Wohngebiete. Gehen Sie in ein Gebäude, schließen Sie ' +
    'Fenster und Türen. Näheres: https://warnung.example/hafen\n';
const END = 'Türen zu!';
// cellbroadcastd drops a text it had, also from the run before, so each has a number
let number = 0;
const warning = length => `${global.stage.width}/${++number}. ${PART.repeat(12)}`.slice(0, length - END.length - 1) + ' ' + END;

let device;
const now = () => GLib.get_monotonic_time();
async function finger(from, to) {
    device ??= global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    device.notify_touch_down(now(), 0, ...from);
    for (let i = 1; i <= 12; i++) {
        await sleep(16);
        device.notify_touch_motion(now(), 0, from[0] + (to[0] - from[0]) * i / 12, from[1] + (to[1] - from[1]) * i / 12);
    }
    await sleep(16);
    device.notify_touch_up(now(), 0);
}

const rect = actor => {
    const {origin, size} = actor.get_transformed_extents();
    return {x1: origin.x, y1: origin.y, x2: origin.x + size.width, y2: origin.y + size.height};
};
const send = text => Gio.DBus.system.call('org.freedesktop.ModemManager1', '/org/freedesktop/ModemManager1',
    'org.freedesktop.DBus.Mock', 'AddCbm', new GLib.Variant('(uus)', [2, 4370, text]), null, 0, -1, null, null);
const source = () => Main.messageTray.getSources().find(s => s.policy.id === 'org.freedesktop.cbd');
const messageIn = (list, text) => {
    for (const group of list._messageView.messages) {
        for (const [n, message] of group._notificationToMessage ?? []) {
            if (n.body === text)
                return message;
        }
    }
    return null;
};
// all of the text is laid out, and no line ends off the screen
function whole(message, text) {
    const label = message._bodyLabel;
    const {x1, x2} = rect(label);
    return label.clutter_text.text === text && !label.clutter_text.get_layout().is_ellipsized() &&
        label.height >= label.get_preferred_height(label.width)[1] && x1 >= 0 && x2 <= global.stage.width;
}
const state = message => {
    const label = message?._bodyLabel;
    return label && `${label.clutter_text.text.length} characters, ${JSON.stringify(rect(label))}`;
};
// the finger pushes the list up until it stays
async function readToTheEnd(list, message) {
    const view = list._scrollView;
    const {x1, x2, y1, y2} = rect(view);
    for (let i = 0; i < 40; i++) {
        const {value, upper, page_size: page} = view.vadjustment;
        if (value >= upper - page - 1)
            break;
        await finger([(x1 + x2) / 2, y2 - 20], [(x1 + x2) / 2, y1 + 20]);
        await sleep(50);
    }
    await sleep(300);
    return rect(message._bodyLabel).y2 <= rect(view).y2 + 1;
}

async function long() {
    const {width, height} = global.stage;
    const ui = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    await until(() => Main.screenShield.locked && Main.screenShield._dialog, 10000);
    const dialog = Main.screenShield._dialog;
    const list = dialog._notificationsBox;
    // the longest a network can send: 15 parts of 93 characters
    for (const [scale, length] of [[1, 600], [1.5, 600], [1.5, 1395]]) {
        const name = `${width}x${height}, text ${scale * 100} %, ${length} characters:`;
        const text = warning(length);
        ui.set_double('text-scaling-factor', scale);
        send(text);
        const message = await until(() => messageIn(list, text), 5000);
        await sleep(600);
        check(`${name} all of it on the lock screen`, message && whole(message, text), state(message));
        check(`${name} with room to read`, list._scrollView.height >= 200, list._scrollView.height);
        check(`${name} a finger gets to the end, and not to the prompt`,
            message && await readToTheEnd(list, message) && dialog._activePage === dialog._clockNotificationsBox);
        source()?.destroy();
        await until(() => !source(), 2000);
        await sleep(300);
    }
    check('the clock is back afterwards', dialog._clock.visible);

    Main.screenShield.deactivate(false);
    await until(() => !Main.sessionMode.isLocked, 5000);
    await sleep(500);
    const text = warning(1395);
    send(text);
    const banner = await until(() => Main.messageTray._banner, 5000);
    await sleep(800);
    check('the banner is on the screen', banner && rect(banner).y1 >= 0 && rect(banner).y2 <= height, banner && JSON.stringify(rect(banner)));
    check('and says that there is more', banner?._bodyLabel.clutter_text.get_layout().is_ellipsized(), state(banner));
    if (banner) {
        const {x1, y1} = rect(banner.titleLabel);
        await finger([x1 + 10, y1 + 5], [x1 + 10, y1 + 5]);
    }
    const {menu} = Main.panel.statusArea.quickSettings;
    check('a tap opens the list', await until(() => menu.isOpen, 3000));
    await sleep(800);
    const message = messageIn(menu._messageList, text);
    check('with all of it', message && whole(message, text), state(message));
    check('and a finger gets to the end', message && await readToTheEnd(menu._messageList, message));
}

export async function run() {
    if (started)
        return;
    started = true;
    try {
        await until(() => Main.extensionManager.lookup('shell@atoll')?.stateObj?._started, 30000);
        await long();
    } catch (e) {
        check('no exception', false, `${e.message}\n${e.stack}`);
    }
    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(Meta.ExitCode.SUCCESS);
}
