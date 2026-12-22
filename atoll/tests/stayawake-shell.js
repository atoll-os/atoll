// stayawake-shell.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll.
//   A  no reason: a press of the power key goes on to gsd-media-keys and locks nothing
//   B  an MPRIS player on the bus that plays, a hotspot that is on, and the tile each keep the phone awake: a press locks
//      at once, whatever lock-delay says, and gsd-media-keys does not hear of it
//   C  a volume key or a notification after it finds the phone locked
//   D  on the lit lock screen a press turns the panel off
//   E  the lock turned off in Settings: the panel goes off, nothing locks
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const POWER = 116, VOLUME_UP = 115;     // evdev
const say = (...a) => console.log(['TEST', ...a].join(' '));
let failures = 0;
function check(name, ok, detail = '') {
    say(ok ? 'PASS' : 'FAIL', name, detail);
    if (!ok)
        failures++;
}
const sleep = ms => new Promise(resolve => GLib.timeout_add_once(GLib.PRIORITY_DEFAULT, ms, resolve));
async function until(test, ms = 5000) {
    for (let waited = 0; !test() && waited < ms; waited += 50)
        await sleep(50);
    return test();
}

const shield = () => Main.screenShield;
const state = () => `active=${shield().active} locked=${shield().locked}`;
const back = () => !shield().active && !shield().locked;

const DISPLAY = 'org.gnome.Mutter.DisplayConfig', DISPLAY_PATH = '/org/gnome/Mutter/DisplayConfig';
const setPanel = mode => Gio.DBus.session.call(DISPLAY, DISPLAY_PATH, 'org.freedesktop.DBus.Properties', 'Set',
    new GLib.Variant('(ssv)', [DISPLAY, 'PowerSaveMode', new GLib.Variant('i', mode)]), null, 0, -1, null, null);
let panel = null;
const panelMode = () => panel.get_cached_property('PowerSaveMode')?.unpack();

let keyboard = null;
async function press(key) {
    keyboard.notify_key(GLib.get_monotonic_time(), key, Clutter.KeyState.PRESSED);
    await sleep(100);
    keyboard.notify_key(GLib.get_monotonic_time(), key, Clutter.KeyState.RELEASED);
}
async function unlock() {
    shield().deactivate(false);
    await until(back);
    setPanel(0);
    await until(() => panelMode() === 0);
    await sleep(700);                   // powerkey.js: a press right after the panel came on only wakes
}

async function main() {
    const extension = () => Main.extensionManager.lookup('shell@atoll')?.stateObj;
    const part = name => extension()._parts[extension()._running.indexOf(name)];
    await until(() => extension()?._started, 10000);
    const awake = part('stayawake').part;
    // not new_sync(): the shell itself answers
    Gio.DBusProxy.new(Gio.DBus.session, 0, null, DISPLAY, DISPLAY_PATH, DISPLAY, null,
        (_o, res) => (panel = Gio.DBusProxy.new_finish(res)));
    await until(() => panel);
    keyboard = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const settings = new Gio.Settings({schema_id: 'org.gnome.desktop.screensaver'});
    settings.set_boolean('lock-enabled', true);
    settings.set_uint('lock-delay', 60);

    // gsd-media-keys' grabs, and what it would hear of them; gsd-power, which blanks as the screen saver goes active
    const service = Main.shellDBusService;
    const heard = [];
    const actions = new Map([['XF86PowerOff', Meta.KeyBindingFlags.IGNORE_AUTOREPEAT], ['XF86AudioRaiseVolume', 0]]
        .map(([name, flags]) => [service._grabAcceleratorForSender(name, Shell.ActionMode.ALL, flags,
            Gio.DBus.session.get_unique_name()), name]));
    service._emitAcceleratorSignal = (signal, action) => signal === 'AcceleratorActivated' && heard.push(actions.get(action));
    shield().connect('active-changed', () => shield().active && setPanel(3));
    await unlock();

    await press(POWER);
    await until(() => heard.length > 0);
    await sleep(1000);
    check('A no reason: the press goes on, nothing locks', heard.join() === 'XF86PowerOff' && back(), `${heard} ${state()}`);

    const player = Gio.DBusConnection.new_for_address_sync(GLib.getenv('DBUS_SESSION_BUS_ADDRESS'),
        Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, null, null);
    Gio.DBusExportedObject.wrapJSObject(`<node><interface name="org.mpris.MediaPlayer2.Player">
        <property name="PlaybackStatus" type="s" access="read"/></interface></node>`, {PlaybackStatus: 'Playing'})
        .export(player, '/org/mpris/MediaPlayer2');
    const nm = part('hotspot').nm;
    const active = nm.active;
    // the tile's reason goes when gnome-session refuses, and there is none here
    awake._session = {inhibit: async () => 1, uninhibit: async () => {}};
    for (const [reason, begin, end] of [
        ['media', () => Gio.bus_own_name_on_connection(player, 'org.mpris.MediaPlayer2.test', 0, null, null),
            () => awake.want('media', false)],
        ['hotspot', () => {
            nm.active = () => ({id: 'x', ssid: 'x', secured: true});
            nm._changed();
        }, () => {
            nm.active = active;
            nm._changed();
        }],
        ['switch', () => awake.want('switch', true), () => awake.want('switch', false)],
    ]) {
        begin();
        const held = await until(() => awake.awake);
        heard.length = 0;
        await press(POWER);
        check(`B ${reason}: a press locks at once`, held && await until(() => shield().locked, 500) && heard.length === 0,
            `${held} ${state()} ${heard}`);
        await until(() => panelMode() === 3);
        await press(VOLUME_UP);
        shield()._wakeUpScreen();
        setPanel(0);                    // gsd-power's part
        await sleep(500);
        check(`C ${reason}: a volume key and a notification find it locked`, shield().locked, state());
        await unlock();
        end();
        check(`B ${reason}: over`, !awake.awake);
    }

    awake.want('test', true);
    shield().lock(false);
    await until(() => panelMode() === 3);
    setPanel(0);
    await until(() => panelMode() === 0);
    await sleep(700);
    await press(POWER);
    check('D on the lit lock screen: the panel off, still locked', await until(() => panelMode() === 3, 2000) &&
        shield().locked, `${state()} panel ${panelMode()}`);
    await unlock();

    settings.set_boolean('lock-enabled', false);
    await press(POWER);
    await until(() => panelMode() === 3, 2000);
    await sleep(500);
    check('E the lock turned off: the panel off, not locked', panelMode() === 3 && !shield().locked,
        `${state()} panel ${panelMode()}`);

    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}

let started = false;
export function init() {
    if (!Main.layoutManager._startingUp)
        GLib.idle_add_once(GLib.PRIORITY_DEFAULT, () => run());
    GLib.timeout_add_seconds_once(GLib.PRIORITY_DEFAULT, 120, () => {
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
