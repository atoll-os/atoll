// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
//
// wakescreen-shell.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll.
//   A  the phone held awake, the power key on the lit lock screen: the panel off, still locked
//   B  Do Not Disturb: a notification leaves it dark
//   C  at the ear: a notification leaves it dark, and WakeUpScreen does not go out to gsd-power
//   D  a notification lights it, and it goes dark again by itself 15 s later, still locked
//   E  one more, and a touch: it is still on after more than 15 s
//   F  one more, and an unlock: the panel stays on
//   G  the screen off and not locked yet (the lock delay): a notification locks and lights it
//   H  the same, the power key: the user is back, not locked
//   I  the same, the lock turned off in Settings: a notification lifts the shield, as in GNOME
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

const POWER = 116;                      // evdev
const say = (...a) => console.log(['TEST', ...a].join(' '));
let failures = 0;
function check(name, ok, detail = '') {
    say(ok ? 'PASS' : 'FAIL', name, detail);
    if (!ok)
        failures++;
}
const sleep = ms => new Promise(resolve => GLib.timeout_add_once(GLib.PRIORITY_DEFAULT, ms, resolve));
const now = () => GLib.get_monotonic_time() / 1000;
async function until(test, ms = 5000) {
    const end = now() + ms;
    while (!test() && now() < end)
        await sleep(50);
    return test();
}

const DISPLAY = 'org.gnome.Mutter.DisplayConfig', DISPLAY_PATH = '/org/gnome/Mutter/DisplayConfig';
const setPanel = mode => Gio.DBus.session.call(DISPLAY, DISPLAY_PATH, 'org.freedesktop.DBus.Properties', 'Set',
    new GLib.Variant('(ssv)', [DISPLAY, 'PowerSaveMode', new GLib.Variant('i', mode)]), null, 0, -1, null, null);
let panel = null;
const off = () => panel.get_cached_property('PowerSaveMode')?.unpack() === 3;
const on = () => panel.get_cached_property('PowerSaveMode')?.unpack() === 0;

function notify() {
    const source = new MessageTray.Source({title: 'Test', iconName: 'dialog-information-symbolic'});
    Main.messageTray.add(source);
    source.addNotification(new MessageTray.Notification({source, title: 'Invented', body: 'Nothing',
        urgency: MessageTray.Urgency.NORMAL}));
    return source;
}

async function main() {
    const extension = () => Main.extensionManager.lookup('shell@atoll')?.stateObj;
    const part = name => extension()._parts[extension()._running.indexOf(name)];
    await until(() => extension()?._started, 10000);
    // not new_sync(): the shell itself answers
    Gio.DBusProxy.new(Gio.DBus.session, 0, null, DISPLAY, DISPLAY_PATH, DISPLAY, null,
        (_o, res) => (panel = Gio.DBusProxy.new_finish(res)));
    await until(() => panel);
    const seat = global.stage.context.get_backend().get_default_seat();
    const keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const finger = seat.create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    const press = async () => {
        keyboard.notify_key(GLib.get_monotonic_time(), POWER, Clutter.KeyState.PRESSED);
        await sleep(60);
        keyboard.notify_key(GLib.get_monotonic_time(), POWER, Clutter.KeyState.RELEASED);
    };
    const service = Main.shellDBusService;
    service._grabAcceleratorForSender('XF86PowerOff', Shell.ActionMode.ALL, Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
        Gio.DBus.session.get_unique_name());
    service._emitAcceleratorSignal = () => {};
    // what would go out to gsd-power
    let asked = 0;
    Main.screenShield.connect('wake-up-screen', () => asked++);

    const awake = part('stayawake').part;
    awake._session = {inhibit: async () => 1, uninhibit: async () => {}};
    awake.want('test', true);
    const {screenShield: shield} = Main;
    if (!shield.locked)
        shield.lock(false);
    await until(() => shield.locked && shield.active);
    setPanel(0);
    await until(on);
    await sleep(700);                   // powerkey.js: a press right after the panel came on only wakes
    await press();
    check('A the power key on the lit lock screen: dark, locked', await until(off, 2000) && shield.locked);
    await sleep(500);

    const banners = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
    banners.set_boolean('show-banners', false);
    notify();
    await sleep(1500);
    check('B Do Not Disturb: dark', off());
    banners.set_boolean('show-banners', true);
    await sleep(200);

    const near = part('proximity') ?? {};
    const dark = Object.getOwnPropertyDescriptor(near, 'dark');
    Object.defineProperty(near, 'dark', {configurable: true, get: () => true});
    asked = 0;
    notify();
    await sleep(1500);
    check('C at the ear: dark, gsd-power not asked', off() && asked === 0, `asked ${asked}`);
    if (dark)
        Object.defineProperty(near, 'dark', dark);
    else
        delete near.dark;

    let at = now();
    notify();
    check('D a notification lights it', await until(on, 3000));
    const lit = now();
    await until(off, 20000);
    const seconds = (now() - lit) / 1000;
    check('D dark again by itself after 15 s, locked', off() && seconds > 13.5 && seconds < 17 && shield.locked,
        `lit after ${Math.round(lit - at)} ms, for ${seconds.toFixed(1)} s`);

    notify();
    await until(on, 3000);
    at = now();
    await sleep(1000);
    finger.notify_touch_down(GLib.get_monotonic_time(), 0, 180, 200);
    await sleep(60);
    finger.notify_touch_up(GLib.get_monotonic_time(), 0);
    await until(off, 16000);
    check('E a touch: still lit after 16 s', on(), `${((now() - at) / 1000).toFixed(1)} s`);

    await press();
    await until(off, 2000);
    await sleep(500);
    notify();
    await until(on, 3000);
    shield.deactivate(false);
    await until(() => !shield.active);
    await until(off, 16000);
    check('F unlocked: still lit after 16 s', on() && !shield.locked);

    const grace = async () => {
        // the unlock waits for what the lock screen has to say (no GDM here), and asks for the panel itself
        await until(() => !shield.active, 15000);
        await sleep(800);
        shield.activate(false);
        await until(() => shield.active);
        setPanel(3);
        await until(off);
        await sleep(700);
        return shield.active && !shield.locked;
    };
    let open = await grace();
    notify();
    const came = await until(on, 3000);
    await sleep(500);
    check('G not locked yet, a notification: locked and lit', open && came && shield.locked && shield.active &&
        Main.sessionMode.isLocked, `not locked before: ${open}, now locked ${shield.locked}, active ${shield.active}`);
    check('G ... and nothing dark over it', !shield._shortLightbox.visible && !shield._longLightbox.visible);
    shield.deactivate(false);

    open = await grace();
    await press();
    check('H not locked yet, the power key: lit and open', open && await until(() => on() && !shield.active, 15000) &&
        !shield.locked);

    const lock = new Gio.Settings({schema_id: 'org.gnome.desktop.screensaver'});
    lock.set_boolean('lock-enabled', false);
    open = await grace();
    notify();
    check('I the lock turned off, a notification: open, not locked', open && await until(() => !shield.active, 15000) &&
        !shield.locked);
    lock.reset('lock-enabled');

    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}

let started = false;
export function init() {
    if (!Main.layoutManager._startingUp)
        GLib.idle_add_once(GLib.PRIORITY_DEFAULT, () => run());
    GLib.timeout_add_seconds_once(GLib.PRIORITY_DEFAULT, 150, () => {
        say('FAIL', 'timed out');
        Meta.exit(Meta.ExitCode.ERROR);
    });
}

export async function run() {
    if (started)
        return;
    started = true;
    await main().catch(e => {
        logError(e);
        Meta.exit(Meta.ExitCode.ERROR);
    });
}
