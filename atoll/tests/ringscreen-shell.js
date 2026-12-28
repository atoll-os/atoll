// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
//
// ringscreen-shell.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll. The proximity sensor says
// near all along, as the 6T's does after a restart until something came near and went: that must not keep it dark.
//   A  a call rings in for 20 s on the dark lock screen: lit all the time, dark within 15 s after its end, still locked
//   B  an alarm's sound for 20 s: the same
//   C  the power key while a call rings: the screen stays dark
//   D  a call that is not one that rings in (answered): nobody asks for the screen
//   E  the screen off and not locked yet (the lock delay): a call that has no window locks and lights it
//   F  the same, an alarm's sound
//   G  unlocked, an alarm's sound, as one tried out in GNOME Clocks, and a finger over a sensor that works: never dark
//   H  the power key just before an alarm sounds, the panel off once it does: lit
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const POWER = 116, SHIFT = 42;          // evdev
const RINGING_IN = 3, ACTIVE = 4, TERMINATED = 7;       // MMCallState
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

// ModemManager with one call at most, whose state only signals tell of
const MM = 'org.freedesktop.ModemManager1', MM_PATH = '/org/freedesktop/ModemManager1', CALL = `${MM}.Call`;
const CALL_PATH = `${MM_PATH}/Call/1`;
async function modem() {
    Gio.DBus.system.register_object(MM_PATH, Gio.DBusNodeInfo.new_for_xml(`<node>
        <interface name="org.freedesktop.DBus.ObjectManager">
            <method name="GetManagedObjects"><arg direction="out" type="a{oa{sa{sv}}}"/></method>
        </interface></node>`).interfaces[0],
    (_c, _s, _p, _i, _m, _params, invocation) => invocation.return_value(new GLib.Variant('(a{oa{sa{sv}}})', [{}])),
    null, null);
    let owned = false;
    Gio.bus_own_name_on_connection(Gio.DBus.system, MM, Gio.BusNameOwnerFlags.NONE, () => (owned = true), null);
    await until(() => owned);
    await sleep(500);
}
const sensor = {claims: 0, near: true, object: null};
function setNear(near) {
    sensor.near = near;
    sensor.object.emit_property_changed('ProximityNear', new GLib.Variant('b', near));
}
async function nearSensor() {
    sensor.object = Gio.DBusExportedObject.wrapJSObject(`<node><interface name="net.hadess.SensorProxy">
        <method name="ClaimProximity"/><method name="ReleaseProximity"/>
        <property name="HasProximity" type="b" access="read"/><property name="ProximityNear" type="b" access="read"/>
    </interface></node>`, {
        HasProximity: true,
        get ProximityNear() {
            return sensor.near;
        },
        ClaimProximity: () => sensor.claims++,
        ReleaseProximity: () => {},
    });
    sensor.object.export(Gio.DBus.system, '/net/hadess/SensorProxy');
    let owned = false;
    Gio.bus_own_name_on_connection(Gio.DBus.system, 'net.hadess.SensorProxy', Gio.BusNameOwnerFlags.NONE,
        () => (owned = true), null);
    await until(() => owned);
}
const emit = (path, iface, member, args) => Gio.DBus.system.emit_signal(null, path, iface, member, args);
const state = value => ({State: new GLib.Variant('i', value)});
const callAdded = value => emit(MM_PATH, 'org.freedesktop.DBus.ObjectManager', 'InterfacesAdded',
    new GLib.Variant('(oa{sa{sv}})', [CALL_PATH, {[CALL]: state(value)}]));
const callState = value => emit(CALL_PATH, 'org.freedesktop.DBus.Properties', 'PropertiesChanged',
    new GLib.Variant('(sa{sv}as)', [CALL, state(value), []]));

function alarm() {
    const player = Gio.Subprocess.new(['pw-cat', '--playback', '--raw', '--rate', '48000', '--channels', '1',
        '--format', 's16', '--media-role', 'Alarm', '/dev/zero'], Gio.SubprocessFlags.STDERR_SILENCE);
    return () => player.force_exit();
}

async function main() {
    const extension = () => Main.extensionManager.lookup('shell@atoll')?.stateObj;
    const part = name => extension()._parts[extension()._running.indexOf(name)];
    await until(() => extension()?._started, 10000);
    // not new_sync(): the shell itself answers
    Gio.DBusProxy.new(Gio.DBus.session, 0, null, DISPLAY, DISPLAY_PATH, DISPLAY, null,
        (_o, res) => (panel = Gio.DBusProxy.new_finish(res)));
    await until(() => panel);
    await nearSensor();
    await modem();
    const keyboard = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const touch = (key = POWER) => {
        keyboard.notify_key(GLib.get_monotonic_time(), key, Clutter.KeyState.PRESSED);
        keyboard.notify_key(GLib.get_monotonic_time(), key, Clutter.KeyState.RELEASED);
    };

    const {screenShield: shield} = Main;
    if (!shield.locked)
        shield.lock(false);
    await until(() => shield.locked && shield.active);
    // gsd-power: lit for 15 s from the last WakeUpScreen
    let asked = 0, timer = 0, dark = 0;
    shield.connect('wake-up-screen', () => {
        asked++;
        setPanel(0);
        if (timer)
            GLib.source_remove(timer);
        timer = GLib.timeout_add_once(GLib.PRIORITY_DEFAULT, 15000, () => {
            timer = 0;
            setPanel(3);
        });
    });
    panel.connect('g-properties-changed', () => {
        if (off())
            dark++;
    });
    // until the last touch or key is long enough ago
    await sleep(2500);

    const rings = async (letter, what, begin) => {
        setPanel(3);
        await until(off);
        await sleep(500);
        const end = begin();
        check(`${letter} ${what}: lit`, await until(on, 6000));
        dark = 0;
        await sleep(20000);
        check(`${letter} ${what}: still lit after 20 s, never dark`, on() && dark === 0, `dark ${dark} times`);
        end();
        const at = now();
        check(`${letter} ${what} no more: dark, locked`, await until(off, 17000) && shield.locked,
            `after ${((now() - at) / 1000).toFixed(1)} s`);
        asked = 0;
        await sleep(3000);
        check(`${letter} and nobody asks any more`, off() && asked === 0);
    };
    await rings('A', 'a call rings in', () => {
        callAdded(RINGING_IN);
        return () => callState(TERMINATED);
    });
    await rings('B', 'an alarm sounds', alarm);

    callState(RINGING_IN);
    await until(on);
    await sleep(1000);
    touch();
    setPanel(3);
    await until(off);
    asked = 0;
    await sleep(11500);
    check('C turned off by hand while it rings: dark', off() && asked === 0, `asked ${asked}`);
    callState(TERMINATED);
    await sleep(200);

    // the shield's fade: the panel goes off about a second after the key
    setPanel(0);
    await until(on);
    await sleep(2500);
    touch();
    await sleep(400);
    const quiet = alarm();
    await sleep(700);
    setPanel(3);
    await until(off, 1000);
    const relit = await until(on, 2000);
    await sleep(3000);
    check('H turned off by hand just before an alarm sounds: lit', relit && on());
    quiet();
    await sleep(1300);
    setPanel(3);
    await until(off);
    await sleep(300);
    asked = 0;

    callState(ACTIVE);
    await sleep(1500);
    check('D an answered call: nobody asks', off() && asked === 0, `asked ${asked}`);
    callState(TERMINATED);

    const grace = async (letter, what, begin) => {
        shield.deactivate(false);
        await until(() => !shield.active);
        await sleep(300);
        shield.activate(false);
        await until(() => shield.active);
        setPanel(3);
        await until(off);
        await sleep(300);
        const open = shield.active && !shield.locked;
        const end = begin();
        const lit = await until(on, 6000);
        await sleep(300);
        check(`${letter} not locked yet, ${what}: locked and lit`, open && lit && shield.locked && shield.active,
            `not locked before: ${open}, now locked ${shield.locked}, active ${shield.active}`);
        end();
        await sleep(1300);
    };
    await grace('E', 'a call rings in', () => {
        callState(RINGING_IN);
        return () => callState(TERMINATED);
    });
    await grace('F', 'an alarm sounds', alarm);

    shield.deactivate(false);
    await until(() => !shield.active);
    setPanel(0);
    await until(on);
    await sleep(1500);
    const {claims} = sensor;
    const stop = alarm();
    await until(() => sensor.claims > claims);
    await sleep(300);
    dark = 0;
    for (let i = 0; i < 6; i++) {
        setNear(false);
        await sleep(200);
        touch(SHIFT);           // the finger is in use
        setNear(true);
        await sleep(300);
    }
    check('G unlocked, an alarm\'s sound, a finger over the sensor: never dark', sensor.claims > claims && on() && dark === 0 &&
        !shield.active, `dark ${dark} times, ${sensor.claims - claims} claims`);
    stop();
    await sleep(1300);
    check('the part runs', !!part('ringscreen'));
    check('the sensor was asked', sensor.claims > 0, `${sensor.claims} claims`);

    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}

let started = false;
export function init() {
    if (!Main.layoutManager._startingUp)
        GLib.idle_add_once(GLib.PRIORITY_DEFAULT, () => run());
    GLib.timeout_add_seconds_once(GLib.PRIORITY_DEFAULT, 170, () => {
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
