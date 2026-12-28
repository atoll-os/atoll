// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
//
// cellbroadcast-ring.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll.
//   A  a warning on the dark lock screen: lit as long as it is heard, dark within 17 s after that, still locked
//   B  the power key while it is heard: the screen stays dark, also when the sound starts again (it is a file of 3 s,
//      which feedbackd plays again and again)
//   C  the phone is near something, as in a pocket: dark, and the warning is heard all the same; away from it: lit
//   E  the volume: the highest level has the sink that is always at 100 %, although the alarm's was turned down and muted;
//      the next level has the alarm's
//   D  no lock is wanted, and the screen is off: lit with the warning on it, nothing opened
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {getMixerControl} from 'resource:///org/gnome/shell/ui/status/volume.js';

const POWER = 116;                      // evdev
const HIGHEST = 4370;                   // the channel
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

const MM = 'org.freedesktop.ModemManager1', MM_PATH = '/org/freedesktop/ModemManager1';
const warn = (text, channel = HIGHEST) => Gio.DBus.system.call(MM, MM_PATH, 'org.freedesktop.DBus.Mock', 'AddCbm',
    new GLib.Variant('(uus)', [2, channel, text]), null, 0, -1, null, null);

// iio-sensor-proxy
let near = false, sensor = null;
function sensors() {
    sensor = Gio.DBusExportedObject.wrapJSObject(`<node><interface name="net.hadess.SensorProxy">
        <method name="ClaimProximity"/><method name="ReleaseProximity"/>
        <property name="HasProximity" type="b" access="read"/><property name="ProximityNear" type="b" access="read"/>
    </interface></node>`, {
        HasProximity: true,
        get ProximityNear() {
            return near;
        },
        ClaimProximity() {},
        ReleaseProximity() {},
    });
    sensor.export(Gio.DBus.system, '/net/hadess/SensorProxy');
    return new Promise(resolve => Gio.bus_own_name_on_connection(Gio.DBus.system, 'net.hadess.SensorProxy',
        Gio.BusNameOwnerFlags.NONE, () => resolve(), null));
}
function setNear(value) {
    near = value;
    sensor.emit_property_changed('ProximityNear', new GLib.Variant('b', near));
}

async function main() {
    const extension = () => Main.extensionManager.lookup('shell@atoll')?.stateObj;
    const part = name => extension()._parts[extension()._running.indexOf(name)];
    await until(() => extension()?._started, 10000);
    const heard = () => part('rolevolumes').ringing;
    // the role that is heard, as WirePlumber says it
    const role = () => new TextDecoder().decode(GLib.spawn_command_line_sync('pw-metadata 0')[1])
        .match(/volume\.control' value:'.*input\.loopback\.sink\.role(\.\w+)/)?.[1];
    // the sound is over, not only between two rounds of the file
    const silence = async ms => {
        let since = now();
        const end = now() + ms;
        while (now() < end && now() - since < 1500) {
            await sleep(20);
            if (heard())
                since = now();
        }
        return now() - since >= 1500 ? since : 0;
    };
    // not new_sync(): the shell itself answers
    Gio.DBusProxy.new(Gio.DBus.session, 0, null, DISPLAY, DISPLAY_PATH, DISPLAY, null,
        (_o, res) => (panel = Gio.DBusProxy.new_finish(res)));
    await until(() => panel);
    await sensors();
    const keyboard = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const powerKey = () => {
        keyboard.notify_key(GLib.get_monotonic_time(), POWER, Clutter.KeyState.PRESSED);
        keyboard.notify_key(GLib.get_monotonic_time(), POWER, Clutter.KeyState.RELEASED);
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
    await sleep(2500);                  // the last touch or key is long enough ago

    // A
    setPanel(3);
    await until(off);
    await sleep(300);
    warn('Flood in the harbour');
    check('A a warning: lit', await until(on, 6000));
    check('A it is heard in the Silent mode', await until(heard, 3000));
    const mixer = getMixerControl();
    const sinkNamed = name => mixer.get_sinks().find(s => s.name.endsWith(`.${name}`));
    const full = mixer.get_vol_max_norm(), name = role();
    const sink = sinkNamed('emergency');
    check('E the highest level: at 100 %', name?.endsWith('.emergency') && sink?.volume === full && !sink.is_muted,
        `${name} ${sink?.volume / full} ${sink?.is_muted}`);
    const alarm = sinkNamed('alarm');
    check('E the alarm was turned down and muted: 30 %', Math.round(100 * alarm?.volume / full) === 30 && !alarm.is_muted,
        `${alarm?.volume / full} ${alarm?.is_muted}`);
    dark = 0;
    const from = now(), end = await silence(20000);
    check('A lit as long as it is heard', end - from > 8000 && dark === 0 && on(),
        `${((end - from) / 1000).toFixed(1)} s, dark ${dark} times`);
    check('A then dark, and locked', await until(off, 17000) && shield.locked, `after ${((now() - end) / 1000).toFixed(1)} s`);
    asked = 0;
    await sleep(2000);
    check('A and nobody asks any more', off() && asked === 0);

    // B
    warn('Storm in the harbour');
    await until(on, 6000);
    await until(heard, 3000);
    await sleep(500);
    powerKey();
    setPanel(3);
    await until(off);
    await sleep(100);
    asked = 0;
    const left = now(), over = await silence(20000);
    check('B turned off by hand while it is heard: dark to the end', off() && asked === 0 && over - left > 6000,
        `asked ${asked}, ${((over - left) / 1000).toFixed(1)} s`);

    // C
    await sleep(500);
    setNear(true);
    const sent = now();
    warn('Smoke in the harbour');
    await until(heard, 6000);
    const heardAt = now();
    check('C near: dark', await until(off, 1000), `${Math.round(now() - heardAt)} ms after the sound began`);
    let lit = 0, silent = 0;
    for (const stop = now() + 5000; now() < stop; await sleep(50)) {
        lit += on() ? 1 : 0;
        silent = heard() ? 0 : silent + 50;
        if (silent > 1000)
            break;
    }
    check('C and it stays dark, and the warning is heard', lit === 0 && silent < 1000 && shield.locked,
        `lit ${lit}, silent ${silent} ms, ${Math.round(now() - sent)} ms after it came`);
    setNear(false);
    check('C away while it is heard: lit', await until(on, 2000) && !!(heard() || await until(heard, 500)));
    await silence(15000);

    // E
    GLib.spawn_command_line_sync('fbcli -P full');
    warn('Ice in the harbour', 4373);
    await until(heard, 6000);
    const lower = role();
    check('E the next level: as loud as an alarm', lower?.endsWith('.alarm'), lower);
    await silence(8000);
    GLib.spawn_command_line_sync('fbcli -P silent');

    // D
    new Gio.Settings({schema_id: 'org.gnome.desktop.screensaver'}).set_boolean('lock-enabled', false);
    new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'}).set_boolean('show-banners', false);
    Main.messageTray.getSources().forEach(s => s.destroy());
    shield.deactivate(false);
    await until(() => !shield.active);
    await sleep(300);
    shield.activate(false);
    await until(() => shield.active);
    setPanel(3);
    await until(off);
    warn('Fog in the harbour');
    check('D no lock is wanted: lit', await until(on, 6000));
    await until(heard, 3000);
    await sleep(4000);
    check('D the lock screen is still there', shield.active && !shield.locked && on(), `active ${shield.active}`);

    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}

let started = false;
export function init() {
    if (!Main.layoutManager._startingUp)
        GLib.idle_add_once(GLib.PRIORITY_DEFAULT, () => run());
    GLib.timeout_add_seconds_once(GLib.PRIORITY_DEFAULT, 100, () => {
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
