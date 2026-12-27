// cellbroadcast.sh's automation script, inside GNOME Shell started with --mode=atoll, locked, as a phone starts. The
// warnings come from the stand-in for ModemManager through the real cellbroadcastd.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Urgency} from 'resource:///org/gnome/shell/ui/messageTray.js';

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

const FEEDBACK = `<node><interface name="org.sigxcpu.Feedback"><method name="TriggerFeedback">
    <arg type="s" direction="in"/><arg type="s" direction="in"/><arg type="a{sv}" direction="in"/>
    <arg type="i" direction="in"/><arg type="u" direction="out"/></method>
    <method name="EndFeedback"><arg type="u" direction="in"/></method></interface></node>`;

async function warnings() {
    const rings = [], ended = [];
    const feedbackd = Gio.DBusExportedObject.wrapJSObject(FEEDBACK, {
        TriggerFeedback: (app, event, hints, seconds) =>
            rings.push([app, event, hints.important?.deepUnpack() ?? false, seconds].join(' ')),
        EndFeedback: id => ended.push(id),
    });
    feedbackd.export(Gio.DBus.session, '/org/sigxcpu/Feedback');
    Gio.DBus.session.own_name('org.sigxcpu.Feedback', Gio.BusNameOwnerFlags.REPLACE, null, null);

    const settings = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
    const source = () => Main.messageTray.getSources().find(s => s.policy.id === 'org.freedesktop.cbd');
    let woken = 0;
    Main.screenShield.connect('wake-up-screen', () => woken++);
    // a warning from the network, and its notification or undefined
    const send = async (channel, text) => {
        rings.length = 0;
        ended.length = 0;
        woken = 0;
        Gio.DBus.system.call('org.freedesktop.ModemManager1', '/org/freedesktop/ModemManager1',
            'org.freedesktop.DBus.Mock', 'AddCbm', new GLib.Variant('(uus)', [2, channel, text]), null, 0, -1, null, null);
        const found = () => source()?.notifications.find(n => n.body === text);
        await until(found, 5000);
        await sleep(300);
        return found();
    };
    // the message on the lock screen, as it is drawn
    const shown = text => {
        const find = a => a.get_children().some(c => c.visible && (c.text?.includes(text) || find(c)));
        return find(Main.screenShield._dialog._notificationsBox);
    };

    check('the session is locked', await until(() => Main.screenShield.locked && Main.screenShield._dialog, 10000));
    settings.set_boolean('show-banners', false);
    settings.set_boolean('show-in-lock-screen', false);

    let n = await send(4370, 'Flood in the harbour');
    check('highest level: a warning with a title of ours', n?.title === 'Emergency Alert', n?.title);
    check('Atoll\'s name over it', n?.source.title === 'Emergency Alerts', n?.source.title);
    check('it is urgent and a tap leaves it', n?.urgency === Urgency.CRITICAL && n?.resident);
    check('it turns the screen on, in Do Not Disturb', woken > 0);
    check('its text is on the lock screen, against the setting', await until(() => shown('Flood in the harbour'), 3000));
    check('it is heard in every mode, for 10 seconds',
        rings.join() === 'org.freedesktop.cbd message-new-cellbroadcast true 10', rings.join());
    n?.activate();
    check('it is still there after a tap', source()?.notifications.includes(n));
    check('and still heard', ended.length === 0);
    n?.destroy();
    check('taken away: no sound any more', await until(() => ended.length === 1, 2000));

    n = await send(4373, 'Storm in the harbour');
    check('third level: urgent, wakes, silent in Do Not Disturb',
        n?.urgency === Urgency.CRITICAL && woken > 0 && rings.length === 0, `${n?.urgency} ${woken} ${rings}`);
    settings.set_boolean('show-banners', true);
    n = await send(4396, 'Smoke in the harbour');
    check('lowest level: not urgent, heard as the mode says', n?.title === 'Safety Information' &&
        n.urgency === Urgency.NORMAL && rings.join() === 'org.freedesktop.cbd message-new-cellbroadcast false -1',
    `${n?.title} ${n?.urgency} ${rings}`);
    check('a test is not shown', !await send(4380, 'Test in the harbour'));

    // The screen is off, but not locked yet (the lock delay). To wake it as it is would open the phone, with nobody there
    const shield = Main.screenShield;
    const lightsOut = () => shield._shortLightbox.visible || shield._longLightbox.visible;
    const screenOff = async () => {
        source()?.destroy();
        shield.deactivate(false);
        await until(() => !shield.active && !shield.locked, 3000);
        await sleep(300);
        shield.activate(false);
        await until(() => shield.active, 3000);
        shield._shortLightbox.lightOn(0);
        await sleep(300);
        return shield.active && !shield.locked && lightsOut();
    };
    for (const [channel, banners, text] of [[4370, false, 'Ice'], [4370, true, 'Snow'], [4373, false, 'Hail'],
        [4396, true, 'Dust']]) {
        settings.set_boolean('show-banners', banners);
        const what = `${channel}, ${banners ? 'banners' : 'Do Not Disturb'}`;
        check(`${what}: the screen is off and not locked`, await screenOff());
        n = await send(channel, `${text} in the harbour`);
        await sleep(3000);              // GNOME Shell takes two to leave the lock screen
        check(`${what}: the warning locks it`, n && shield.locked && shield.active &&
            Main.sessionMode.currentMode === 'unlock-dialog', `locked ${shield.locked}, active ${shield.active}`);
        check(`${what}: with the screen on and the text there`, woken > 0 && !lightsOut() &&
            await until(() => shown(`${text} in the harbour`), 3000), `${woken} ${lightsOut()}`);
    }
    // nobody wants a lock: the warning is seen, and does not open the phone either
    const saver = new Gio.Settings({schema_id: 'org.gnome.desktop.screensaver'});
    saver.set_boolean('lock-enabled', false);
    settings.set_boolean('show-banners', false);
    await screenOff();
    await send(4370, 'Fog in the harbour');
    await sleep(3000);
    check('without a lock: the screen on, the text there, nothing opened', shield.active && !shield.locked && woken > 0 &&
        !lightsOut() && await until(() => shown('Fog in the harbour'), 3000), `active ${shield.active}, ${woken}, ${lightsOut()}`);
    saver.set_boolean('lock-enabled', true);
    settings.set_boolean('show-banners', true);
    shield.lock(false);
    await until(() => shield.locked, 3000);

    const atoll = Main.extensionManager.lookup('shell@atoll').stateObj;
    const i = atoll._running.indexOf('cellbroadcast');
    atoll._running.splice(i, 1);
    const part = atoll._parts.splice(i, 1)[0];
    part.destroy();
    n = await send(4370, 'Fire in the harbour');
    check('without the part: cellbroadcastd\'s own', n?.title === 'Nation Wide Alert' && n.urgency !== Urgency.CRITICAL &&
        rings.length === 0 && !n.source.policy.detailsInLockScreen, `${n?.title} ${n?.urgency} ${rings}`);
}

export async function run() {
    if (started)
        return;
    started = true;
    try {
        await until(() => Main.extensionManager.lookup('shell@atoll')?.stateObj?._started, 30000);
        await warnings();
        say(failures ? `${failures} FAILED` : 'ALL PASSED');
    } catch (e) {
        logError(e);
    }
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
