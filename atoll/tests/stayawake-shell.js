// stayawake-shell.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll.
//   A  no reason: a press of the power key goes on to gsd-media-keys and locks nothing
//   B  an MPRIS player on the bus that plays, a hotspot that is on, and the tile each keep the phone awake: a press locks
//      at once, whatever lock-delay says, and gsd-media-keys does not hear of it
//   C  a volume key or a notification after it finds the phone locked
//   D  on the lit lock screen a press turns the panel off
//   F  plugged in (a stand-in UPower) with Automatic Suspend off for it: a press locks at once, the tile's
//      subtitle says so, no icon in the top bar; the switch in the tile's menu is GNOME's key; the cable pulled: the
//      press goes on
//   G  the tile's menu on the lock screen: the switch, no Power Settings
//   H  callpause.js in the running shell, unlocked and locked: a call (a stand-in GNOME Calls) pauses the player and holds
//      the phone awake, and after the call it plays on
//   E  the lock turned off in Settings: the panel goes off, nothing locks
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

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

async function callCase(awake) {
    const connect = () => Gio.DBusConnection.new_for_address_sync(GLib.getenv('DBUS_SESSION_BUS_ADDRESS'),
        Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, null, null);
    const [podcast, calls] = [connect(), connect()];
    const asked = [];
    let status = 'Playing';
    const object = Gio.DBusExportedObject.wrapJSObject(`<node><interface name="org.mpris.MediaPlayer2.Player">
        <method name="Pause"/><method name="Play"/>
        <property name="CanPause" type="b" access="read"/>
        <property name="PlaybackStatus" type="s" access="read"/></interface></node>`, {
        CanPause: true,
        get PlaybackStatus() {
            return status;
        },
        Pause: () => set('Pause', 'Paused'),
        Play: () => set('Play', 'Playing'),
    });
    const set = (method, to) => {
        asked.push(method);
        status = to;
        object.emit_property_changed('PlaybackStatus', new GLib.Variant('s', to));
    };
    object.export(podcast, '/org/mpris/MediaPlayer2');
    Gio.bus_own_name_on_connection(podcast, 'org.mpris.MediaPlayer2.podcast', 0, null, null);
    await until(() => awake._reasons.get('media')?.until === Infinity);
    Gio.bus_own_name_on_connection(calls, 'org.gnome.Calls', 0, null, null);
    await sleep(300);
    const signal = (name, args) => calls.emit_signal(null, '/org/gnome/Calls', 'org.freedesktop.DBus.ObjectManager',
        name, args);
    for (const locked of [false, true]) {
        const where = locked ? 'locked' : 'unlocked';
        if (locked) {
            shield().lock(false);
            await until(() => shield().locked);
        }
        asked.length = 0;
        const path = `/org/gnome/Calls/Call/${Number(locked)}`;
        signal('InterfacesAdded', new GLib.Variant('(oa{sa{sv}})',
            [path, {'org.gnome.Calls.Call': {State: new GLib.Variant('u', 5)}}]));
        check(`H ${where}: a call rings, the player is paused`, await until(() => asked.join() === 'Pause', 2000), asked.join());
        check(`H ${where}: held awake for it`, await until(() => awake._reasons.has('call'), 1000));
        signal('InterfacesRemoved', new GLib.Variant('(oas)', [path, ['org.gnome.Calls.Call']]));
        check(`H ${where}: the call over, it plays on`, await until(() => asked.join() === 'Pause,Play', 4000) &&
            await until(() => !awake._reasons.has('call'), 1000), asked.join());
        check(`H ${where}: as the screen was`, shield().locked === locked, state());
    }
    podcast.close_sync(null);
    calls.close_sync(null);
    await until(() => awake._reasons.get('media')?.until !== Infinity);
    awake.want('media', false);
    await unlock();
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

    const plugged = new Gio.Settings({schema_id: 'org.gnome.settings-daemon.plugins.power'});
    const KEY = 'sleep-inactive-ac-type';
    plugged.set_string(KEY, 'suspend');
    let onBattery = false;
    const system = Gio.DBusConnection.new_for_address_sync(GLib.getenv('DBUS_SYSTEM_BUS_ADDRESS'),
        Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, null, null);
    const upower = Gio.DBusExportedObject.wrapJSObject(`<node><interface name="org.freedesktop.UPower">
        <property name="OnBattery" type="b" access="read"/></interface></node>`, {
        get OnBattery() {
            return onBattery;
        },
    });
    upower.export(system, '/org/freedesktop/UPower');
    Gio.bus_own_name_on_connection(system, 'org.freedesktop.UPower', 0, null, null);
    const toggle = awake._toggle;
    const tile = toggle._toggle;
    const items = tile.menu?._getMenuItems() ?? [];
    const item = items.find(i => i instanceof PopupMenu.PopupSwitchMenuItem);
    const settingsItem = items.find(i => i.label?.text === 'Power Settings');
    await until(() => part('stayawake').charger?._proxy?.g_name_owner);
    await sleep(300);
    check('F plugged in, the key at suspend: no reason, the switch off', !awake.awake && item?.state === false);
    item?.toggle();
    check('F the switch writes the key and holds', plugged.get_string(KEY) === 'nothing' &&
        await until(() => awake.awake));
    check('F the tile: off, with its subtitle, no icon in the top bar', !tile.checked && tile.subtitle === 'Plugged in' &&
        !toggle._icon.visible, `${tile.checked} ${tile.subtitle} ${toggle._icon.visible}`);
    const button = tile._box.get_first_child();
    check('F the title is short, the menu and the screen reader have the whole name', tile.title === 'Awake' &&
        button.get_accessible().get_name() === 'Stay Awake' && tile.menu._headerTitle.text === 'Stay Awake',
        `${tile.title} ${button.get_accessible().get_name()} ${tile.menu._headerTitle.text}`);
    const shade = Main.panel.statusArea.quickSettings.menu;
    const collapse = part('shadecollapse');
    shade.open(false);
    collapse.expand();
    await sleep(600);
    collapse._edit.enter();
    await sleep(300);
    const name = collapse._edit._widgets.get('atoll.stay-awake')?.accessible_name;
    check('F the edit mode says the whole name', name?.startsWith('Stay Awake,'), name);
    shade.close(false);
    await sleep(300);
    heard.length = 0;
    await press(POWER);
    check('F plugged in: a press locks at once', await until(() => shield().locked, 500) && heard.length === 0,
        `${state()} ${heard}`);
    check('G locked: the switch, no Power Settings', item?.visible && settingsItem?.visible === false);
    await until(() => panelMode() === 3);       // else it goes off after the unlock, and the next press only wakes
    await unlock();
    check('G unlocked: Power Settings', await until(() => settingsItem?.visible, 2000));
    onBattery = true;
    upower.emit_property_changed('OnBattery', new GLib.Variant('b', true));
    check('F the cable pulled: over', await until(() => !awake.awake && tile.subtitle === null), `${tile.subtitle}`);
    heard.length = 0;
    await press(POWER);
    await until(() => heard.length > 0);
    await sleep(500);
    check('F the cable pulled: the press goes on, nothing locks', heard.join() === 'XF86PowerOff' && back(),
        `${heard} ${state()}`);
    plugged.set_string(KEY, 'suspend');
    check('F the switch follows the key', await until(() => item?.state === false, 2000));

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

    awake.want('test', false);
    await callCase(awake);
    awake.want('test', true);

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
