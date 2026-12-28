// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
//
// reminders-lock.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll as on the 6T, on its locked
// lock screen at 360x780, with the real calendar server and evolution-data-server (reminders-lock-client.js).
//   A  a reminder comes on the lock screen, turns the screen on, is heard once, and says nothing about the event
//   B  with the app's "details in the lock screen" it does, without it no more; with "show in the lock screen" off
//      there is no message
//   C  unlocked: "Snooze" in the notification takes it away and asks to be woken in 9 minutes; "Dismiss" takes it away
//   D  Do Not Disturb, and the app's sounds off: shown, not heard
//   E  what is no new reminder is not heard: another app's notification, one the shell brings back as it starts
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

import {automation, check, describe, locked, shield, sleep, unlock, until} from './lock-window.js';

const APP = 'org.gnome.Shell.CalendarServer';
const ask = (method, title) => new Promise((resolve, reject) => Gio.DBus.session.call('org.atollos.Test.Calendar', '/test',
    'org.atollos.Test.Calendar', method, title ? new GLib.Variant('(s)', [title]) : null, null,
    Gio.DBusCallFlags.NO_AUTO_START, -1, null, (c, res) => {
        try {
            resolve(c.call_finish(res).deepUnpack()[0]);
        } catch (e) {
            reject(e);
        }
    }));
const heard = async () => {
    await sleep(300);
    return (await ask('Heard')).join(', ');
};
const source = () => Main.messageTray.getSources().find(s => s.policy.id === APP);
const reminder = title => source()?.notifications.find(n => n.body?.includes(title));
const master = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
const settings = new Gio.Settings({
    schema_id: 'org.gnome.desktop.notifications.application',
    path: '/org/gnome/desktop/notifications/application/org-gnome-shell-calendarserver/',
});

const texts = actor => !actor.mapped ? [] : [...typeof actor.text === 'string' ? [actor.text] : [],
    ...actor.get_children().flatMap(texts)];
const onLockScreen = () => texts(shield()._dialog._notificationsBox).join(' | ');

async function comes(title) {
    await ask('Add', title);
    await until(() => reminder(title), 15000);
    await sleep(700);
    return reminder(title);
}
const press = (notification, label) => notification.actions.find(a => a.label === label)?.activate();

async function cases() {
    await until(() => Main.extensionManager.lookup('shell@atoll')?.state === 1, 10000);
    await heard();
    let woken = 0;
    const id = shield().connect('wake-up-screen', () => woken++);
    await comes('Dentist');
    check('A: a reminder comes on the lock screen', locked() && /Reminder/.test(onLockScreen()), `${onLockScreen()}, ${describe()}`);
    check('A: and turns the screen on', woken > 0);
    shield().disconnect(id);
    check('A: it says nothing about the event', !/Dentist/.test(onLockScreen()), onLockScreen());
    let sounds = await heard();
    check('A: it is heard once', sounds === 'message-new-instant -1', sounds);

    settings.set_boolean('details-in-lock-screen', true);
    await sleep(500);
    check('B: with its details in the lock screen, it names the event', /Dentist/.test(onLockScreen()), onLockScreen());
    settings.set_boolean('details-in-lock-screen', false);
    await sleep(500);
    check('B: without them no more', !/Dentist/.test(onLockScreen()), onLockScreen());
    settings.set_boolean('show-in-lock-screen', false);
    await sleep(500);
    check('B: not shown in the lock screen: no message', !/Reminder|Dentist/.test(onLockScreen()), onLockScreen());
    settings.set_boolean('show-in-lock-screen', true);

    await unlock();
    const before = GLib.get_real_time() / 1e6;
    press(reminder('Dentist'), 'Snooze');
    await until(() => !reminder('Dentist'));
    let minutes = 0;
    for (let i = 0; i < 50 && Math.round(minutes) !== 9; i++) {
        minutes = (await ask('Wakeup') - before) / 60;
        await sleep(100);
    }
    check('C: "Snooze" takes it away and asks to be woken in 9 minutes', !reminder('Dentist') && Math.round(minutes) === 9,
        `${minutes} min`);
    await comes('Lunch');
    sounds = await heard();
    check('C: a reminder while unlocked is heard once', sounds === 'message-new-instant -1', sounds);
    press(reminder('Lunch'), 'Dismiss');
    check('C: "Dismiss" takes it away', await until(() => !reminder('Lunch')));

    master.set_boolean('show-banners', false);
    let shown = !!await comes('Meeting');
    sounds = await heard();
    check('D: Do Not Disturb: there, not heard', shown && sounds === '', `${shown}, ${sounds}`);
    master.set_boolean('show-banners', true);
    settings.set_boolean('enable-sound-alerts', false);
    shown = !!await comes('Tea');
    sounds = await heard();
    check('D: its sounds off: there, not heard', shown && sounds === '', `${shown}, ${sounds}`);
    settings.set_boolean('enable-sound-alerts', true);

    for (const [name, to, acknowledged] of [['another app\'s notification', MessageTray.getSystemSource(), false],
        ['a reminder from before the shell\'s start', source(), true]]) {
        const n = new MessageTray.Notification({source: to, title: 'Test', body: 'Test'});
        n.acknowledged = acknowledged;
        to.addNotification(n);
        sounds = await heard();
        check(`E: ${name} is not heard`, sounds === '', sounds);
        n.destroy();
    }
}

export const {init, run} = automation(cases);
