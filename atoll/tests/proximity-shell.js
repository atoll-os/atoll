// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
//
// proximity-shell.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll, on its lock screen.
//   J  a call rings in and the sensor's first reading is near: lit, and the taps reach the call's window; far, then near:
//      dark, no tap does; the sensor's service restarted and still near: lit, and the taps reach it
//   A  a call rings in, nothing near: lit, and the taps reach the call's window
//   B  near while it rings: dark, and no tap reaches the window; the panel turned on by something else goes off again
//   C  far while it rings: lit, and the taps reach the window again
//   D  the power key while near: lit, and the taps reach the window
//   E  it stops ringing while near: the panel stays dark, the claim is given back, the phone still locked
//   F  answered while near: dark and deaf all through, with one claim; away: lit, and the taps reach the window
//   G  a finger is down when the sensor gets covered, as a thumb may that answers: its tap still counts
//   I  the screen off and not locked yet, a call at the ear and away: neither opened nor locked; one that rings in: locked
//   K  unlocked, it rings and is near: lit, and the taps reach the window; locked while it rings: dark; unlocked: lit;
//      answered: dark, unlocked as it is
//   H  unlocked, the call's window among the others: near, no tap reaches it
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    ACTIVE as CALLS_ACTIVE, INCOMING, NONE, ask, automation, check, keys, locked, now, open, over, pokeEverywhere, setCall,
    shield, sleep, start, touch, unlock, until,
} from './lock-window.js';

const POWER = 116;                      // evdev
const DISPLAY = 'org.gnome.Mutter.DisplayConfig', DISPLAY_PATH = '/org/gnome/Mutter/DisplayConfig';
const setPanel = mode => Gio.DBus.session.call(DISPLAY, DISPLAY_PATH, 'org.freedesktop.DBus.Properties', 'Set',
    new GLib.Variant('(ssv)', [DISPLAY, 'PowerSaveMode', new GLib.Variant('i', mode)]), null, 0, -1, null, null);
let panel = null;
const off = () => panel.get_cached_property('PowerSaveMode')?.unpack() === 3;
const on = () => panel.get_cached_property('PowerSaveMode')?.unpack() === 0;

const names = new Map();
function own(name) {
    return new Promise(resolve => names.set(name, Gio.bus_own_name_on_connection(Gio.DBus.system, name,
        Gio.BusNameOwnerFlags.NONE, () => resolve(), null)));
}

// ModemManager with one call at most, whose state only signals tell of
const MM = 'org.freedesktop.ModemManager1', MM_PATH = '/org/freedesktop/ModemManager1', CALL = `${MM}.Call`;
const RINGING_IN = 3, ACTIVE = 4, TERMINATED = 7;       // MMCallState
async function modem() {
    Gio.DBus.system.register_object(MM_PATH, Gio.DBusNodeInfo.new_for_xml(`<node>
        <interface name="org.freedesktop.DBus.ObjectManager">
            <method name="GetManagedObjects"><arg direction="out" type="a{oa{sa{sv}}}"/></method>
        </interface></node>`).interfaces[0],
    (_c, _s, _p, _i, _m, _params, invocation) => invocation.return_value(new GLib.Variant('(a{oa{sa{sv}}})', [{}])),
    null, null);
    await own(MM);
}
const modemCall = state => Gio.DBus.system.emit_signal(null, `${MM_PATH}/Call/1`, 'org.freedesktop.DBus.Properties',
    'PropertiesChanged', new GLib.Variant('(sa{sv}as)', [CALL, {State: new GLib.Variant('i', state)}, []]));

// iio-sensor-proxy
const sensor = {near: false, claims: 0, releases: 0};
let sensorObject = null;
async function sensors() {
    sensorObject = Gio.DBusExportedObject.wrapJSObject(`<node><interface name="net.hadess.SensorProxy">
        <method name="ClaimProximity"/><method name="ReleaseProximity"/>
        <property name="HasProximity" type="b" access="read"/><property name="ProximityNear" type="b" access="read"/>
    </interface></node>`, {
        HasProximity: true,
        get ProximityNear() {
            return sensor.near;
        },
        ClaimProximity: () => sensor.claims++,
        ReleaseProximity: () => sensor.releases++,
    });
    sensorObject.export(Gio.DBus.system, '/net/hadess/SensorProxy');
    await own('net.hadess.SensorProxy');
}
function setNear(near) {
    sensor.near = near;
    sensorObject.emit_property_changed('ProximityNear', new GLib.Variant('b', near));
}
const held = () => sensor.claims - sensor.releases;

// the taps all over the screen that reach the call's window
async function taps() {
    const before = (await ask('calls', 'Counts')).call;
    await pokeEverywhere(false);
    await sleep(200);
    return (await ask('calls', 'Counts')).call - before;
}
function power() {
    keys.notify_key(now(), POWER, Clutter.KeyState.PRESSED);
    keys.notify_key(now(), POWER, Clutter.KeyState.RELEASED);
}

async function cases() {
    const extension = () => Main.extensionManager.lookup('shell@atoll')?.stateObj;
    await until(() => extension()?._started, 10000);
    // not new_sync(): the shell itself answers
    Gio.DBusProxy.new(Gio.DBus.session, 0, null, DISPLAY, DISPLAY_PATH, DISPLAY, null,
        (_o, res) => (panel = Gio.DBusProxy.new_finish(res)));
    await until(() => panel);
    await Promise.all([modem(), sensors()]);
    // as gsd-media-keys grabs it
    Main.shellDBusService._grabAcceleratorForSender('XF86PowerOff', Shell.ActionMode.ALL,
        Meta.KeyBindingFlags.IGNORE_AUTOREPEAT, Gio.DBus.session.get_unique_name());
    shield().connect('wake-up-screen', () => setPanel(0));
    await start('calls');

    // J
    sensor.near = true;
    await setCall(INCOMING);
    const window = await open('calls', 'call');
    await until(() => held() === 1);
    await sleep(500);
    let count = await taps();
    check('J it rings, the first reading is near: lit, the taps reach the call\'s window', on() && over(window) && count > 20,
        `${count} taps`);
    setNear(false);
    await sleep(100);
    setNear(true);
    check('J far, then near: dark', await until(off));
    count = await taps();
    check('J ... and no tap reaches the call\'s window', count === 0 && off(), `${count} taps`);
    Gio.bus_unown_name(names.get('net.hadess.SensorProxy'));
    sensor.claims = sensor.releases = 0;
    await until(on);
    await own('net.hadess.SensorProxy');
    await until(() => held() === 1);
    await sleep(500);
    count = await taps();
    check('J the sensor\'s service restarted, still near: lit, the taps reach the window', on() && count > 20 && held() === 1,
        `${count} taps, held ${held()}`);
    setNear(false);
    await sleep(100);

    // A
    count = await taps();
    check('A it rings: lit, the taps reach the call\'s window', on() && over(window) && count > 20, `${count} taps`);

    // B
    setNear(true);
    check('B near while it rings: dark', await until(off));
    count = await taps();
    check('B ... and no tap reaches the call\'s window', count === 0 && off(), `${count} taps`);
    setPanel(0);
    await until(on, 500);
    check('B ... turned on by something else: dark again', await until(off, 1000));

    // C
    setNear(false);
    check('C far: lit', await until(on));
    count = await taps();
    check('C ... and the taps reach the call\'s window', count > 20 && on(), `${count} taps`);

    // D
    setNear(true);
    await until(off);
    power();
    check('D the power key while near: lit', await until(on));
    count = await taps();
    check('D ... and the taps reach the call\'s window', count > 20 && on(), `${count} taps`);
    setNear(false);
    await sleep(100);

    // G
    const press = async covered => {
        const {call, released} = await ask('calls', 'Counts');
        touch.notify_touch_down(now(), 0, 180, 500);
        await sleep(100);
        if (covered) {
            setNear(true);
            await until(off);
        }
        touch.notify_touch_up(now(), 0);
        await sleep(100);
        const counts = await ask('calls', 'Counts');
        return `${counts.call - call} down, ${counts.released - released} up`;
    };
    await sleep(500);                   // no double tap with the ones before
    const plain = await press(false);
    await sleep(500);
    const covered = await press(true);
    check('G a tap whose finger is down as the sensor gets covered still counts',
        plain === '1 down, 1 up' && covered === '1 down, 1 up', `${plain}; covered ${covered}`);
    setNear(false);
    await until(on);
    count = await taps();
    check('G ... and later taps arrive as ever', count > 20, `${count} taps`);

    // F
    setNear(true);
    await until(off);
    const {claims} = sensor;
    let lit = 0;
    const id = panel.connect('g-properties-changed', () => {
        if (on())
            lit++;
    });
    await setCall(CALLS_ACTIVE);        // the app is faster than the modem
    await sleep(300);
    modemCall(ACTIVE);
    count = await taps();
    await sleep(1500);
    check('F answered while near: dark all through, on one claim', off() && lit === 0 && sensor.claims === claims &&
        held() === 1, `lit ${lit} times, ${sensor.claims - claims} more claims, held ${held()}`);
    check('F ... and no tap reaches the call\'s window', count === 0, `${count} taps`);
    panel.disconnect(id);
    setNear(false);
    check('F away from the ear: lit', await until(on));
    count = await taps();
    check('F ... and the taps reach the call\'s window', count > 20, `${count} taps`);
    modemCall(TERMINATED);
    await setCall(NONE);
    check('F the call ends: the claim is given back', await until(() => held() === 0));

    // E
    modemCall(RINGING_IN);
    await until(() => held() === 1);
    setNear(true);
    await until(off);
    modemCall(TERMINATED);
    check('E no more ringing while near: the claim is given back', await until(() => held() === 0));
    await sleep(500);
    check('E ... and it stays dark and locked', off() && locked());
    setNear(false);
    await sleep(300);
    check('E ... also away from it', off());

    // H
    await unlock();
    setPanel(0);
    modemCall(ACTIVE);
    await until(() => held() === 1 && on());
    count = await taps();
    check('H unlocked, far: the taps reach the window', count > 20 && !locked() && !over(window), `${count} taps`);
    setNear(true);
    await until(off);
    count = await taps();
    check('H near: none does', count === 0 && off(), `${count} taps`);
    modemCall(TERMINATED);
    check('H hung up: lit', await until(on));
    setNear(false);

    // K
    await until(() => held() === 0);
    modemCall(RINGING_IN);
    await until(() => held() === 1);
    await sleep(200);
    let blanked = 0;
    const watch = panel.connect('g-properties-changed', () => {
        if (off())
            blanked++;
    });
    setNear(true);
    await sleep(300);
    count = await taps();
    setNear(false);
    await sleep(100);
    setNear(true);
    await sleep(300);
    check('K unlocked, it rings, near twice: never dark, the taps reach the window', on() && blanked === 0 && count > 20 &&
        !shield().active, `dark ${blanked} times, ${count} taps`);
    panel.disconnect(watch);
    shield().lock(false);
    check('K locked while it rings, near: dark', await until(() => off() && locked()));
    await unlock();
    check('K unlocked again: lit', await until(on));
    count = await taps();
    check('K ... and the taps reach the window', count > 20, `${count} taps`);
    modemCall(ACTIVE);
    check('K answered, near: dark', await until(off));
    modemCall(TERMINATED);
    await until(() => held() === 0 && on());
    setNear(false);

    // I
    shield().activate(false);
    await until(() => shield().active);
    modemCall(ACTIVE);
    await until(() => held() === 1);
    await sleep(800);
    setNear(true);
    await until(off);
    setNear(false);
    await until(on);
    await sleep(800);
    check('I not locked yet, a call at the ear and away: as it was', on() && shield().active && !shield().locked,
        `active ${shield().active}, locked ${shield().locked}`);
    modemCall(TERMINATED);
    await until(() => held() === 0);
    setNear(true);
    modemCall(RINGING_IN);
    await until(() => held() === 1);
    await sleep(500);
    check('I one that rings in: locked, dark while near', off() && shield().locked);
    setNear(false);
    check('I ... and lit away from it', await until(on) && shield().locked);
    modemCall(TERMINATED);
}

export const {init, run} = automation(cases);
