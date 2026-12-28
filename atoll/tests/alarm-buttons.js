// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
//
// alarm-buttons.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll as on the 6T, on its locked
// lock screen at 360x780. The apps are processes of their own (alarm-buttons-client.js) and say which of their actions
// ran; the buttons are pressed on a virtual touchscreen.
//   A  another program that took Clocks' name on the bus: its buttons ask for the PIN
//   B  an alarm: its title, the time and both buttons in sight, 48 px high; "Stop" shows the press, runs at once, and the
//      phone stays locked
//   C  "Snooze", and the buttons when the same alarm rings again
//   D  a timer: "Stop" and "Keep Going"
//   E  another action of Clocks, and a tap on the message itself: they ask for the PIN
//   F  another app with a notification that says it is from Clocks, and one with its own: they ask for the PIN
//   G  two alarms at once: both can be stopped, one after the other, also when the two are spread out
//   H  the screen off, not locked yet (the lock delay): an alarm locks it, and "Stop" works
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {DIR, automation, check, describe, locked, now, shield, sleep, unlock, until} from './lock-window.js';

const NAMES = {clocks: 'org.gnome.clocks', other: 'org.atollos.Test.Other'};
const ALARM = [['Stop', 'stop-alarm'], ['Snooze', 'snooze-alarm']];
const ask = (client, method, signature = null, ...args) => new Promise((resolve, reject) => Gio.DBus.session.call(
    NAMES[client], '/test', 'org.atollos.Test.Client', method, signature ? new GLib.Variant(signature, args) : null, null,
    Gio.DBusCallFlags.NO_AUTO_START, -1, null, (c, res) => {
        try {
            resolve(c.call_finish(res).deepUnpack()[0]);
        } catch (e) {
            reject(e);
        }
    }));
const got = async client => (await ask(client, 'Got')).join(', ');

const seat = global.stage.context.get_backend().get_default_seat();
const touch = seat.create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
const down = ({x, y}) => touch.notify_touch_down(now(), 0, x, y);
const up = () => touch.notify_touch_up(now(), 0);
async function tap(at) {
    down(at);
    await sleep(60);
    up();
}

function box(actor) {
    const {origin, size} = actor.get_transformed_extents();
    return {x: origin.x + size.width / 2, y: origin.y + size.height / 2, top: origin.y, left: origin.x,
        bottom: origin.y + size.height, right: origin.x + size.width, height: size.height};
}
function all(actor, test) {
    return [...test(actor) ? [actor] : [], ...actor.get_children().flatMap(c => all(c, test))];
}
const messages = () => all(shield()._dialog._notificationsBox, a => a.notification && a._header);
const button = (label, message = messages()[0]) => message &&
    all(message, a => a.has_style_class_name?.('notification-button') && a.label === label)[0];
// what a finger at its middle hits
function reachable(actor) {
    if (!actor?.mapped)
        return false;
    const {x, y, top, left, bottom, right} = box(actor);
    const hit = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
    return (hit === actor || actor.contains(hit)) && top >= 0 && left >= 0 && right <= global.stage.width &&
        bottom <= global.stage.height;
}
const asksForPin = () => shield()._dialog._activePage === shield()._dialog._promptBox;

async function ring(client, method, signature, ...args) {
    await ask(client, method, signature, ...args);
    await until(() => messages().length);
    await sleep(700);
}
const alarm = (id = 'one', buttons = ALARM, title = 'Alarm') => ring('clocks', 'Ring', '(ssa(ss))', id, title, buttons);

// a tap on LABEL runs WHAT at once and leaves the phone locked
async function runs(name, label, what) {
    const {notification} = messages()[0];
    let gone = false;
    notification.connect('destroy', () => (gone = true));
    await tap(box(button(label)));
    await until(() => gone, 300);
    check(`${name}: "${label}" takes the message away at once`, gone);
    await sleep(500);
    const ran = await got('clocks');
    check(`${name}: and runs, with the phone locked and no PIN asked for`, ran === what && locked() && !asksForPin(),
        `ran "${ran}", PIN ${asksForPin()}, ${describe()}`);
    // a lock screen without the rule asks for the PIN: back to the clock for the next case
    shield()._dialog._showClock();
    await sleep(500);
}
// a tap at AT runs nothing and asks for the PIN
async function waits(name, at) {
    await tap(at);
    await sleep(700);
    const ran = [await got('clocks'), await got('other')].join('');
    check(`${name}: asks for the PIN, and nothing runs`, ran === '' && locked() && asksForPin(),
        `ran "${ran}", PIN ${asksForPin()}, ${describe()}`);
    shield()._dialog._showClock();
    await sleep(500);
}
async function clear() {
    messages().forEach(m => m.notification?.destroy());
    await until(() => !messages().length);
    await sleep(400);
}
// a message as the lock screen of a shell without the rule shows it: its buttons after a tap on the arrow
async function open() {
    const [message] = messages();
    if (!button('Stop')?.mapped)
        await tap(box(message._header.expandButton));
    await sleep(500);
}

async function cases() {
    for (const client of ['clocks', 'other'])
        Gio.Subprocess.new(['gjs', '-m', `${DIR}/alarm-buttons-client.js`, client], Gio.SubprocessFlags.NONE);
    for (const client of ['clocks', 'other']) {
        for (let i = 0, ready = false; i < 100 && !ready; i++) {
            ready = await got(client).then(() => true, () => false);
            await sleep(100);
        }
    }
    const clocks = Main.notificationDaemon._gtkNotificationDaemon._clocksProcess;

    // A
    if (clocks) {
        await until(() => clocks.pid > 0);
        await alarm();
        await open();
        await waits('A: Clocks\' name, but another program', box(button('Stop')));
        await clear();
        // from here on the stand-in is the program that is asked for
        clocks._program = '/usr/bin/gjs';
        await clocks._loadPid(clocks._owner);
        check('A: now its program is known', clocks.runsProgram);
    }

    // B
    await alarm();
    let [message] = messages();
    const buttons = ALARM.map(([label]) => button(label));
    check('B: both buttons in sight', buttons.every(reachable));
    check('B: 48 px high', buttons.every(b => b?.mapped && box(b).height >= 48), buttons.map(b => b && box(b).height).join(' '));
    const time = message._header.timeLabel.text;
    check('B: with title and time', message.titleLabel.mapped && message.titleLabel.text === 'Alarm' &&
        message._header.timeLabel.mapped && /^\d?\d[:∶]\d\d/.test(time), time);
    await open();
    const stop = button('Stop');
    const color = () => stop.get_theme_node().get_background_color().to_string();
    const before = color();
    down(box(stop));
    await sleep(150);
    check('B: a finger on it shows', stop.has_style_pseudo_class('active') && color() !== before, `${before} ${color()}`);
    // off the button again: no press
    touch.notify_touch_motion(now(), 0, 180, 720);
    up();
    await sleep(500);
    check('B: moved off it, nothing runs', await got('clocks') === '' && messages().length === 1);
    await runs('B', 'Stop', 'stop-alarm one');

    // C
    await alarm();
    await open();
    await runs('C', 'Snooze', 'snooze-alarm one');
    await clear();
    await alarm();
    await open();
    await runs('C, again', 'Stop', 'stop-alarm one');
    await clear();

    // D
    const TIMER = [['Stop', 'stop-timer'], ['Keep Going', 'extend-timer']];
    await alarm('timer', TIMER, 'Time is up!');
    await open();
    await runs('D', 'Stop', 'stop-timer timer');
    await clear();
    await alarm('timer', TIMER, 'Time is up!');
    await open();
    await runs('D', 'Keep Going', 'extend-timer timer');
    await clear();

    // E
    await alarm('one', [...ALARM, ['Delete', 'delete-alarm']]);
    await open();
    await waits('E: another action of Clocks', box(button('Delete')));
    [message] = messages();
    await waits('E: the message itself', box(message.titleLabel));
    await clear();

    // F
    await ring('other', 'Pose', '(sa(ss))', 'posed', ALARM);
    await open();
    await waits('F: another app that says it is Clocks', box(button('Stop')));
    await clear();
    await ring('other', 'Ring', '(ssa(ss))', 'own', 'Alarm', ALARM);
    await open();
    await waits('F: another app with the same actions', box(button('Stop')));
    await clear();

    // G
    await alarm('one');
    await alarm('two');
    check('G: two alarms: the buttons of the one on top', reachable(button('Stop')) && reachable(button('Snooze')));
    if (reachable(button('Stop')))
        await runs('G: the second', 'Stop', 'stop-alarm two');
    check('G: then those of the first', messages().length === 1 && reachable(button('Stop')) &&
        reachable(button('Snooze')), `${messages().length} left`);
    if (reachable(button('Stop')))
        await runs('G: the first', 'Stop', 'stop-alarm one');
    await clear();
    await alarm('one');
    await alarm('two');
    // a tap on the one on top spreads the two out
    await tap(box(messages()[0].titleLabel));
    await sleep(700);
    check('G: spread out: the buttons of both', messages().length === 2 &&
        messages().every(m => reachable(button('Stop', m)) && reachable(button('Snooze', m))));
    if (reachable(button('Stop')))
        await runs('G: spread out, the second', 'Stop', 'stop-alarm two');
    check('G: then those of the first', messages().length === 1 && reachable(button('Stop')) &&
        reachable(button('Snooze')), `${messages().length} left`);
    await clear();

    // H
    await unlock();
    shield()._settings.set_uint('lock-delay', 60);
    shield().activate(false);
    await until(() => shield().active);
    check('H: the screen is off and not locked', shield().active && !shield().locked);
    await alarm();
    check('H: the alarm locks it, with the screen on', locked() && !shield()._shortLightbox.visible &&
        !shield()._longLightbox.visible, describe());
    await open();
    await runs('H', 'Stop', 'stop-alarm one');
}

export const {init, run} = automation(cases, () => GLib.getenv('ALARM_BUTTONS_ANYWAY') ||
    Main.notificationDaemon._gtkNotificationDaemon._clocksProcess);
