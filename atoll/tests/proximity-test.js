// proximity.sh's test: shell-atoll/proximity.js, the screen at the ear during a call.
//
// The buses are real: one session bus of the test's own (dbus-run-session) stands for both the system and the session
// bus, with a stand-in ModemManager (an ObjectManager with Call objects whose State the test sets), a stand-in
// iio-sensor-proxy (ClaimProximity and ReleaseProximity counted, ProximityNear set by the test), a stand-in callaudiod
// (SpeakerState) and a stand-in mutter DisplayConfig (PowerSaveMode). The part's own sources read them as they read the
// real ones. The screen's second half (the deaf touch screen) is a counter: it needs the shell.
//
//   A  no call: no claim, the panel on
//   B  a call becomes active: the sensor is claimed, and a far phone leaves the panel on
//   C  near: the panel is off and the touch is deaf; far again: both back
//   D  the call ends while near: the claim is given back and the panel is on again
//   E  held and terminated calls are not at the ear; dialing is
//   F  the speaker on: near does not blank
//   G  a panel that something else turned off is not turned on by the part
//   H  a sensor without HasProximity: inert, logged once for two calls
//   I  no iio-sensor-proxy on the bus: inert, logged once
//   J  a refused claim: inert, logged once, the panel stays on
//   K  a call that is already there when the part starts
//   L  destroy() gives the claim and the panel back
//   M  the power key on the dark screen turns it on; near is ignored until far, the next near darkens it; logged
//   N  the power key's effect ends with the call
//   P  the sensor service goes away while near: the panel is on, the touch works; back during the call: claimed again,
//      also when it finds its sensor only later
//   Q  the call ends in the moment the phone comes near, before the panel's state was read: the panel stays on
//   R  the speaker by the card's profile, as GNOME Calls switches it through WirePlumber: callaudiod says nothing then.
//      The profile wins over callaudiod while a card is in a call's profile, else callaudiod is asked
//   T  a call rings in: claimed; near: dark, also when something lights the panel; far: lit; the power key; answered
//      while near: dark all through on one claim, and the speaker counts only from then on
//   U  an alarm: the claim outlives the ringing for a moment, for the call that was answered; it ends while near: the
//      panel is left dark, and lit when it rings again
//   V  it rings without a usable sensor, or the service goes away: the panel is on
//   W  the first reading is near and stays: ringing, answered, the next call, dialed: lit and not deaf, and logged; far once,
//      then near counts, also at the next claim; the service restarted: near does not count again until far
//   X  unlocked: near does not count while it rings, also after a gap; locked meanwhile it does, unlocked again not; the
//      screen off as it begins: it does, until somebody unlocks; answered: it counts, unlocked too
//   S  blank(), restore() and turnOn() in quick succession: the panel ends as the last one said
//   O  the panel off before the ear (the power key), then near: the power key turns it on all the same
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gio from 'gi://Gio';
import System from 'system';

import {AT_THE_EAR, CALL_ACTIVE, CALL_DIALING, MM, MM_CALL, MM_PATH, ModemCalls, POWER_OFF, POWER_ON, Panel,
    Proximity, ProximitySensor, RING_END_MS, SENSOR, Speaker, CALLAUDIO, DISPLAY} from '../shell-atoll/proximity.js';
import {DisplayPanel} from '../shell-atoll/powerkey.js';
import {incomingCalls} from '../shell-atoll/ringscreen.js';

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`TEST ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
    if (!ok)
        failures++;
}
async function until(cond, ms = 3000) {
    const end = GLib.get_monotonic_time() + ms * 1000;
    for (;;) {
        if (cond())
            return true;
        if (GLib.get_monotonic_time() > end)
            return cond();
        await settle(20);
    }
}
const settle = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

const bus = Gio.bus_get_sync(Gio.BusType.SESSION, null);
const names = new Map();
const own = name => new Promise(resolve => names.set(name, Gio.bus_own_name_on_connection(bus, name,
    Gio.BusNameOwnerFlags.NONE, () => resolve(), null)));

// ---- the stand-in ModemManager --------------------------------------------------------------------------------------
const OM_XML = `<node><interface name="org.freedesktop.DBus.ObjectManager">
  <method name="GetManagedObjects"><arg type="a{oa{sa{sv}}}" direction="out"/></method>
  <signal name="InterfacesAdded"><arg type="o"/><arg type="a{sa{sv}}"/></signal>
  <signal name="InterfacesRemoved"><arg type="o"/><arg type="as"/></signal>
</interface></node>`;
const CALL_XML = `<node><interface name="${MM_CALL}"><property name="State" type="i" access="read"/></interface></node>`;
const calls = new Map();            // path => {state, object}
let nextCall = 0;
const managed = () => Object.fromEntries([...calls].map(([path, c]) =>
    [path, {[MM_CALL]: {State: new GLib.Variant('i', c.state)}}]));
const om = Gio.DBusExportedObject.wrapJSObject(OM_XML, {
    GetManagedObjects: () => new GLib.Variant('(a{oa{sa{sv}}})', [managed()]),
});
om.export(bus, MM_PATH);
function addCall(state) {
    const path = `${MM_PATH}/Call/${++nextCall}`;
    const c = {state};
    c.object = Gio.DBusExportedObject.wrapJSObject(CALL_XML, {get State() {
        return c.state;
    }});
    c.object.export(bus, path);
    calls.set(path, c);
    om.emit_signal('InterfacesAdded', new GLib.Variant('(oa{sa{sv}})',
        [path, {[MM_CALL]: {State: new GLib.Variant('i', state)}}]));
    return path;
}
function setCall(path, state) {
    const c = calls.get(path);
    c.state = state;
    c.object.emit_property_changed('State', new GLib.Variant('i', state));
    c.object.flush();
}
function removeCall(path) {
    const c = calls.get(path);
    c.object.unexport();
    calls.delete(path);
    om.emit_signal('InterfacesRemoved', new GLib.Variant('(oas)', [path, [MM_CALL]]));
}

// ---- the stand-in iio-sensor-proxy ----------------------------------------------------------------------------------
const SENSOR_XML = `<node><interface name="net.hadess.SensorProxy">
  <method name="ClaimProximity"/><method name="ReleaseProximity"/>
  <property name="HasProximity" type="b" access="read"/><property name="ProximityNear" type="b" access="read"/>
</interface></node>`;
const sensor = {has: true, near: false, claims: 0, releases: 0, refuse: false};
const sensorObject = Gio.DBusExportedObject.wrapJSObject(SENSOR_XML, {
    get HasProximity() {
        return sensor.has;
    },
    get ProximityNear() {
        return sensor.near;
    },
    ClaimProximityAsync(_args, invocation) {
        if (sensor.refuse) {
            invocation.return_dbus_error('org.freedesktop.DBus.Error.AccessDenied', 'Sensor claim not allowed');
            return;
        }
        sensor.claims++;
        invocation.return_value(null);
    },
    ReleaseProximityAsync(_args, invocation) {
        sensor.releases++;
        invocation.return_value(null);
    },
});
sensorObject.export(bus, '/net/hadess/SensorProxy');
function setNear(near) {
    sensor.near = near;
    sensorObject.emit_property_changed('ProximityNear', new GLib.Variant('b', near));
    sensorObject.flush();
}
const held = () => sensor.claims - sensor.releases;

// ---- the stand-in callaudiod and DisplayConfig ----------------------------------------------------------------------
const AUDIO_XML = `<node><interface name="org.mobian_project.CallAudio">
  <property name="SpeakerState" type="u" access="read"/></interface></node>`;
const audio = {speaker: 0};
const audioObject = Gio.DBusExportedObject.wrapJSObject(AUDIO_XML, {get SpeakerState() {
    return audio.speaker;
}});
audioObject.export(bus, '/org/mobian_project/CallAudio');
function setSpeaker(v) {
    audio.speaker = v;
    audioObject.emit_property_changed('SpeakerState', new GLib.Variant('u', v));
    audioObject.flush();
}

const DISPLAY_XML = `<node><interface name="org.gnome.Mutter.DisplayConfig">
  <property name="PowerSaveMode" type="i" access="readwrite"/></interface></node>`;
const display = {mode: POWER_ON, modes: []};
const displayObject = Gio.DBusExportedObject.wrapJSObject(DISPLAY_XML, {
    get PowerSaveMode() {
        return display.mode;
    },
    set PowerSaveMode(v) {
        display.mode = v;
        display.modes.push(v);
        displayObject.emit_property_changed('PowerSaveMode', new GLib.Variant('i', v));
    },
});
// something else than the part sets it, and mutter tells
function setPanel(v) {
    display.mode = v;
    displayObject.emit_property_changed('PowerSaveMode', new GLib.Variant('i', v));
}
displayObject.export(bus, '/org/gnome/Mutter/DisplayConfig');

await Promise.all([own(MM), own(SENSOR), own(CALLAUDIO), own(DISPLAY)]);

// ---- the stand-in mixer (the shell's Gvc.MixerControl, as far as the part uses it) ----------------------------------
const Card = GObject.registerClass({
    Properties: {'profile': GObject.ParamSpec.string('profile', '', '', GObject.ParamFlags.READWRITE, '')},
}, class Card extends GObject.Object {});
const Mixer = GObject.registerClass({
    Signals: {'card-added': {param_types: [GObject.TYPE_UINT]}, 'card-removed': {param_types: [GObject.TYPE_UINT]},
        'state-changed': {param_types: [GObject.TYPE_UINT]}},
}, class Mixer extends GObject.Object {
    cards = new Map();

    get_cards() {
        return [...this.cards.values()];
    }

    add(id, profile) {
        const card = new Card({profile});
        this.cards.set(id, card);
        this.emit('card-added', id);
        return card;
    }

    remove(id) {
        this.cards.delete(id);
        this.emit('card-removed', id);
    }
});

// ---- the part, with the stand-ins -----------------------------------------------------------------------------------
function rig({sensorName = SENSOR, mixer = null, locked = true} = {}) {
    const t = {logs: [], deaf: false, deafened: 0, left: 0};
    t.lock = {
        active: locked,
        handlers: new Set(),
        onChanged(callback) {
            this.handlers.add(callback);
            return () => this.handlers.delete(callback);
        },
        set(active) {
            this.active = active;
            this.handlers.forEach(h => h());
        },
    };
    const panel = new Panel(bus);
    const watched = new DisplayPanel(bus);
    t.calls = new ModemCalls(bus);
    t.sensor = new ProximitySensor(bus, sensorName);
    t.speaker = new Speaker(bus, CALLAUDIO, mixer);
    t.part = new Proximity({
        calls: t.calls,
        sensor: t.sensor,
        speaker: t.speaker,
        lock: t.lock,
        isOff: () => watched.isOff(),
        screen: {
            blank: () => {
                t.deaf = true;
                t.deafened++;
                panel.blank();
            },
            restore: () => {
                t.deaf = false;
                panel.restore();
            },
            wake: () => {
                t.deaf = false;
                panel.turnOn();
            },
            leave: () => {
                t.deaf = false;
                t.left++;
                panel.leave();
            },
            onLit: callback => watched.onChanged(() => {
                if (!watched.isOff())
                    callback();
            }),
        },
        log: m => t.logs.push(m),
    });
    t.alarm = {
        active: false,
        handlers: new Set(),
        onChanged(callback) {
            this.handlers.add(callback);
            return () => this.handlers.delete(callback);
        },
        set(active) {
            this.active = active;
            this.handlers.forEach(h => h());
        },
    };
    t.incoming = incomingCalls(bus, bus);
    t.away = 0;
    t.part.onAway(() => t.away++);
    t.unring = t.part.watchRinging([...t.incoming, t.alarm]);
    t.destroy = () => {
        t.part.destroy();
        t.unring();
        t.incoming.forEach(c => c.destroy());
        watched.destroy();
        t.calls.destroy();
        t.speaker.destroy();
    };
    return t;
}

// ---- A, B, C, D ----
{
    const t = rig();
    await settle(200);
    check('A no call: no claim, the panel on', held() === 0 && sensor.claims === 0 && display.mode === POWER_ON);

    const call = addCall(CALL_ACTIVE);
    await until(() => held() === 1);
    check('B an active call: the sensor is claimed', held() === 1, `${sensor.claims}/${sensor.releases}`);
    await settle(100);
    check('B far: the panel stays on, touch works', display.mode === POWER_ON && !t.deaf);

    setNear(true);
    await until(() => display.mode === POWER_OFF);
    check('C near: the panel is off', display.mode === POWER_OFF, `${display.mode}`);
    check('C near: the touch is deaf', t.deaf);

    setNear(false);
    await until(() => display.mode === POWER_ON);
    check('C far again: the panel is on and the touch works', display.mode === POWER_ON && !t.deaf);

    setNear(true);
    await until(() => display.mode === POWER_OFF);
    setCall(call, 7);
    await until(() => held() === 0);
    check('D the call ends while near: the claim is given back', held() === 0, `${sensor.claims}/${sensor.releases}`);
    await until(() => display.mode === POWER_ON);
    check('D ... and the panel is on, the touch works', display.mode === POWER_ON && !t.deaf);
    removeCall(call);
    setNear(false);
    t.destroy();
}

// ---- E ----
{
    check('E the states at the ear: dialing, ringing out, active', AT_THE_EAR.join() === '1,2,4');
    const t = rig();
    const claims = sensor.claims;
    const a = addCall(5);       // held
    await settle(100);
    check('E held: no claim', sensor.claims === claims);
    setCall(a, CALL_DIALING);
    await until(() => sensor.claims === claims + 1);
    check('E dialing: claimed', sensor.claims === claims + 1);
    setCall(a, 5);
    await until(() => held() === 0);
    check('E put on hold: given back', held() === 0);
    removeCall(a);
    t.destroy();
}

// ---- F ----
{
    const t = rig();
    const call = addCall(CALL_ACTIVE);
    await until(() => held() === 1);
    setSpeaker(1);
    await settle(100);
    setNear(true);
    await settle(200);
    check('F speaker on, near: the panel stays on', display.mode === POWER_ON && !t.deaf, `${display.mode}`);
    setSpeaker(0);
    await until(() => display.mode === POWER_OFF);
    check('F speaker off while near: dark', display.mode === POWER_OFF);
    setNear(false);
    await until(() => display.mode === POWER_ON);
    removeCall(call);
    await until(() => held() === 0);
    t.destroy();
}

// ---- G ----
{
    const t = rig();
    const call = addCall(CALL_ACTIVE);
    await until(() => held() === 1);
    display.mode = POWER_OFF;           // the power key, say
    setNear(true);
    await settle(200);
    setNear(false);
    await settle(200);
    check('G a panel that was off already is not turned on', display.mode === POWER_OFF, `${display.mode}`);
    display.mode = POWER_ON;
    removeCall(call);
    await until(() => held() === 0);
    t.destroy();
}

// ---- H ----
{
    sensor.has = false;
    // a sensor proxy has its properties cached when it is made, so the change is made before the part's first look
    const t = rig();
    const claims = sensor.claims;
    const one = addCall(CALL_ACTIVE);
    await until(() => t.logs.length === 1);
    removeCall(one);
    await settle(100);
    const two = addCall(CALL_ACTIVE);
    setNear(true);
    await settle(300);
    check('H no HasProximity: nothing claimed', sensor.claims === claims && display.mode === POWER_ON && !t.deaf);
    check('H logged once for two calls', t.logs.length === 1, JSON.stringify(t.logs));
    removeCall(two);
    setNear(false);
    t.destroy();
    sensor.has = true;
}

// ---- I ----
{
    const t = rig({sensorName: 'net.hadess.NoSuchSensorProxy'});
    const one = addCall(CALL_ACTIVE);
    await until(() => t.logs.length === 1);
    removeCall(one);
    await settle(100);
    const two = addCall(CALL_ACTIVE);
    await settle(300);
    check('I no iio-sensor-proxy: inert, logged once', t.logs.length === 1 && display.mode === POWER_ON && !t.deaf,
        JSON.stringify(t.logs));
    removeCall(two);
    t.destroy();
}

// ---- J ----
{
    sensor.refuse = true;
    const t = rig();
    const one = addCall(CALL_ACTIVE);
    await until(() => t.logs.length === 1);
    setNear(true);
    await settle(200);
    check('J a refused claim: inert, the panel on', display.mode === POWER_ON && !t.deaf && held() === 0);
    check('J the reason is logged', /denied/.test(t.logs[0] ?? ''), JSON.stringify(t.logs));
    removeCall(one);
    setNear(false);
    t.destroy();
    sensor.refuse = false;
}

// ---- K ----
{
    const call = addCall(CALL_ACTIVE);
    const t = rig();
    await until(() => held() === 1);
    check('K a call that was there before the part: claimed', held() === 1);
    t.destroy();
    await until(() => held() === 0);
    removeCall(call);
}

// ---- M ----
{
    const t = rig();
    const call = addCall(CALL_ACTIVE);
    await until(() => held() === 1);
    check('M no dark screen: the power key is not taken', t.part.wake() === false);
    setNear(true);
    await until(() => display.mode === POWER_OFF);
    check('M power key on the dark screen: taken', t.part.wake() === true);
    await until(() => display.mode === POWER_ON);
    check('M ... the panel is on and the touch works, still near', display.mode === POWER_ON && !t.deaf && sensor.near);
    setNear(true);
    await settle(150);
    check('M another near reading does not darken it', display.mode === POWER_ON && !t.deaf, `${display.mode}`);
    setNear(false);
    await settle(100);
    setNear(true);
    await until(() => display.mode === POWER_OFF);
    check('M far, then near: dark again', display.mode === POWER_OFF && t.deaf, `${display.mode}`);
    check('M each reading and change is logged',
        ['claimed for a call, sensor far', 'sensor near', 'screen dark', 'power key', 'screen on', 'sensor far']
            .every(s => t.logs.some(l => l.includes(s))), JSON.stringify(t.logs));
    setCall(call, 7);
    await until(() => held() === 0 && display.mode === POWER_ON);
    removeCall(call);
    setNear(false);
    t.destroy();
}

// ---- N ----
{
    const t = rig();
    const first = addCall(CALL_ACTIVE);
    await until(() => held() === 1);
    setNear(true);
    await until(() => display.mode === POWER_OFF);
    t.part.wake();
    await until(() => display.mode === POWER_ON);
    setCall(first, 7);
    await until(() => held() === 0);
    removeCall(first);
    const second = addCall(CALL_ACTIVE);
    await until(() => held() === 1);
    await until(() => display.mode === POWER_OFF);
    check('N the power key holds for one call only: the next call near is dark', display.mode === POWER_OFF && t.deaf,
        `${display.mode}`);
    setCall(second, 7);
    await until(() => held() === 0 && display.mode === POWER_ON);
    removeCall(second);
    setNear(false);
    t.destroy();
}

// ---- O ----
{
    const t = rig();
    const call = addCall(CALL_ACTIVE);
    await until(() => held() === 1);
    display.mode = POWER_OFF;           // the power key turned it off, away from the ear
    setNear(true);
    await until(() => t.part.dark);
    check('O near on a panel that was off already: dark, the panel off', display.mode === POWER_OFF && t.deaf);
    check('O the power key: taken', t.part.wake() === true);
    await until(() => display.mode === POWER_ON);
    check('O ... and the panel is on, the touch works', display.mode === POWER_ON && !t.deaf, `${display.mode}`);
    setCall(call, 7);
    await until(() => held() === 0);
    removeCall(call);
    setNear(false);
    t.destroy();
}

// ---- L ----
{
    const t = rig();
    const call = addCall(CALL_ACTIVE);
    await until(() => held() === 1);
    setNear(true);
    await until(() => display.mode === POWER_OFF);
    t.destroy();
    await until(() => held() === 0 && display.mode === POWER_ON);
    check('L destroy(): the claim is given back, the panel is on, the touch works',
        held() === 0 && display.mode === POWER_ON && !t.deaf, `${held()} ${display.mode} ${t.deaf}`);
    removeCall(call);
    setNear(false);
}

// ---- P ----
{
    const t = rig();
    const call = addCall(CALL_ACTIVE);
    await until(() => held() === 1);
    setNear(true);
    await until(() => display.mode === POWER_OFF);
    Gio.bus_unown_name(names.get(SENSOR));
    sensor.claims = sensor.releases = 0;        // its claims are gone with it
    await until(() => display.mode === POWER_ON);
    check('P the sensor service gone while near: the panel is on, the touch works', display.mode === POWER_ON && !t.deaf,
        `${display.mode} ${t.deaf}`);
    check('P ... and it is logged', t.logs.some(l => l.includes('went away')), JSON.stringify(t.logs));
    await own(SENSOR);
    await until(() => held() === 1);
    setNear(false);
    await settle(100);
    setNear(true);
    await until(() => display.mode === POWER_OFF);
    check('P back during the call: claimed again, far, then near: dark', held() === 1 && display.mode === POWER_OFF && t.deaf,
        `${held()} ${display.mode}`);

    Gio.bus_unown_name(names.get(SENSOR));
    sensor.claims = sensor.releases = 0;
    await until(() => display.mode === POWER_ON);
    sensor.has = false;
    await own(SENSOR);
    await settle(200);
    check('P back without its sensor yet: not claimed, the panel on', held() === 0 && display.mode === POWER_ON);
    sensor.has = true;
    sensorObject.emit_property_changed('HasProximity', new GLib.Variant('b', true));
    await until(() => held() === 1);
    setNear(false);
    await settle(100);
    setNear(true);
    await until(() => display.mode === POWER_OFF);
    check('P the sensor found: claimed again, far, then near: dark', held() === 1 && display.mode === POWER_OFF, `${held()}`);
    setCall(call, 7);
    await until(() => display.mode === POWER_ON);
    check('P the call ends: the panel is on, the claim given back', display.mode === POWER_ON && held() === 0 && !t.deaf);
    Gio.bus_unown_name(names.get(SENSOR));
    await settle(100);
    await own(SENSOR);
    await settle(200);
    check('P the service restarted with no call: not claimed', held() === 0);
    removeCall(call);
    setNear(false);
    t.destroy();
}

// ---- Q ----
{
    const t = rig();
    const call = addCall(CALL_ACTIVE);
    await until(() => held() === 1);
    setNear(true);
    setCall(call, 7);
    await until(() => held() === 0);
    await settle(300);
    check('Q the call ends as the phone comes near: the panel is on, the touch works', display.mode === POWER_ON && !t.deaf,
        `${display.mode} ${t.deaf}`);
    removeCall(call);
    setNear(false);
    display.mode = POWER_ON;
    t.destroy();
}

// ---- R ----
{
    const HIFI = 'HiFi (Mic1, Mic2, Speaker)';
    const EAR = 'Voice Call (Earpiece, Mic)';
    const LOUD = 'Voice Call (Mic, Speaker)';
    const mixer = new Mixer();
    const card = mixer.add(1, HIFI);
    const t = rig({mixer});
    const call = addCall(CALL_ACTIVE);
    await until(() => held() === 1);
    setNear(true);
    await until(() => display.mode === POWER_OFF);
    check('R the speaker of music (HiFi) is not a call on the speaker: dark', display.mode === POWER_OFF && t.deaf);
    card.profile = EAR;
    await settle(150);
    check('R the earpiece: dark', display.mode === POWER_OFF && t.deaf);
    card.profile = LOUD;
    await until(() => display.mode === POWER_ON);
    check('R the speaker by the profile, near: the panel is on, the touch works', display.mode === POWER_ON && !t.deaf,
        `${display.mode} ${t.deaf}`);
    setNear(false);
    await settle(50);
    setNear(true);
    await settle(200);
    check('R ... and another near leaves it on', display.mode === POWER_ON && !t.deaf, `${display.mode} ${t.deaf}`);
    card.profile = EAR;
    await until(() => display.mode === POWER_OFF);
    check('R back to the earpiece while near: dark', display.mode === POWER_OFF && t.deaf);
    setSpeaker(1);
    await settle(150);
    check('R callaudiod says speaker, the profile the earpiece: dark', display.mode === POWER_OFF && t.deaf);
    card.profile = HIFI;
    await until(() => display.mode === POWER_ON);
    check('R no card in a call profile: callaudiod counts', display.mode === POWER_ON && !t.deaf);
    setSpeaker(0);
    await until(() => display.mode === POWER_OFF);
    const late = mixer.add(2, LOUD);
    await until(() => display.mode === POWER_ON);
    check('R a card that comes later is read', display.mode === POWER_ON && !t.deaf);
    mixer.remove(2);
    await until(() => display.mode === POWER_OFF);
    check('R a card that goes no longer counts', display.mode === POWER_OFF && t.deaf);
    late.profile = EAR;
    setCall(call, 7);
    await until(() => display.mode === POWER_ON && held() === 0);
    removeCall(call);
    setNear(false);
    t.destroy();
    let calledBack = 0;
    t.speaker.onChanged(() => calledBack++);
    card.profile = LOUD;
    mixer.add(3, LOUD);
    check('R destroy(): the mixer is let go', calledBack === 0, `${calledBack}`);
}

// ---- S ----
{
    const run = async (name, start, steps, want) => {
        const panel = new Panel(bus);
        display.mode = POWER_ON;
        if (start === 'dark') {
            panel.blank();
            await until(() => display.mode === POWER_OFF);
            await settle(50);
        } else if (start === 'off') {
            display.mode = POWER_OFF;
        }
        for (const s of steps)
            panel[s]();
        await settle(150);
        check(`S ${name}: ${start}, ${steps.join(', ')}`, display.mode === want, `${display.mode}`);
        // whatever came before, the part still brings the panel back from its own dark
        if (want === POWER_OFF && start !== 'off') {
            panel.restore();
            await until(() => display.mode === POWER_ON);
            check(`S ${name}: ... and restore() turns it on`, display.mode === POWER_ON, `${display.mode}`);
        }
        display.mode = POWER_ON;
    };
    await run('near and far at once', 'on', ['blank', 'restore'], POWER_ON);
    await run('near, far, near at once', 'on', ['blank', 'restore', 'blank'], POWER_OFF);
    await run('far and near at once', 'dark', ['restore', 'blank'], POWER_OFF);
    await run('far, near, far at once', 'dark', ['restore', 'blank', 'restore'], POWER_ON);
    await run('the power key, then far', 'dark', ['turnOn', 'restore'], POWER_ON);
    await run('the power key, then far, near', 'dark', ['turnOn', 'restore', 'blank'], POWER_OFF);
    await run('the power key, then far, on a panel another turned off', 'off', ['turnOn', 'restore'], POWER_ON);
    await run('near and far on a panel another turned off', 'off', ['blank', 'restore'], POWER_OFF);
}

// ---- T ----
{
    const t = rig();
    const call = addCall(3);
    await until(() => held() === 1);
    await settle(100);
    check('T ringing in, far: claimed, the panel on, touch works', held() === 1 && display.mode === POWER_ON && !t.deaf);
    setSpeaker(1);
    setNear(true);
    await until(() => display.mode === POWER_OFF);
    check('T near: dark and deaf, whatever the speaker says', display.mode === POWER_OFF && t.deaf);
    await settle(50);
    setPanel(POWER_ON);
    await until(() => display.mode === POWER_OFF);
    check('T lit by something else: dark again', display.mode === POWER_OFF && t.deaf);
    setNear(false);
    await until(() => display.mode === POWER_ON);
    check('T far while it rings: the panel is on, touch works, and ringscreen is told', display.mode === POWER_ON &&
        !t.deaf && t.away === 1, `${t.away}`);
    setSpeaker(0);
    await settle(50);

    setNear(true);
    await until(() => display.mode === POWER_OFF);
    check('T the power key: taken', t.part.wake() === true);
    await until(() => display.mode === POWER_ON);
    await settle(150);
    check('T ... the panel is on and the touch works, still near', display.mode === POWER_ON && !t.deaf);
    setNear(false);
    await settle(50);
    setNear(true);
    await until(() => display.mode === POWER_OFF);

    const {claims} = sensor;
    display.modes = [];
    setCall(call, CALL_ACTIVE);
    await settle(RING_END_MS + 300);
    check('T answered while near: dark all through, one claim', display.modes.length === 0 && t.deaf && held() === 1 &&
        sensor.claims === claims, `${display.modes} ${held()} ${sensor.claims - claims}`);
    setSpeaker(1);
    await until(() => display.mode === POWER_ON);
    check('T the speaker counts from then on', display.mode === POWER_ON && !t.deaf);
    setSpeaker(0);
    await until(() => display.mode === POWER_OFF);
    setCall(call, 7);
    await until(() => display.mode === POWER_ON);
    check('T hung up: the panel is on at once, the claim given back', display.mode === POWER_ON && held() === 0 && !t.deaf &&
        t.left === 0);
    removeCall(call);
    setNear(false);
    t.destroy();
}

// ---- U ----
{
    const t = rig();
    t.alarm.set(true);
    await until(() => held() === 1);
    setNear(true);
    await until(() => display.mode === POWER_OFF);
    const {claims} = sensor;
    display.modes = [];
    // the ringing's source is gone before the call is active, as with GNOME Calls and ModemManager
    t.alarm.set(false);
    await settle(400);
    check('U no more ringing: dark and claimed for a moment more', t.deaf && held() === 1 && t.part.dark);
    const call = addCall(CALL_ACTIVE);
    await settle(RING_END_MS + 200);
    check('U ... and a call by then keeps both', display.modes.length === 0 && t.deaf && held() === 1 &&
        sensor.claims === claims, `${display.modes} ${held()}`);
    setNear(false);
    await until(() => display.mode === POWER_ON);
    removeCall(call);
    await until(() => held() === 0);

    t.alarm.set(true);
    await until(() => held() === 1);
    setNear(true);
    await until(() => display.mode === POWER_OFF);
    display.modes = [];
    t.alarm.set(false);
    await until(() => held() === 0);
    await settle(200);
    check('U an alarm ends while near: the claim is given back, the panel left dark, the touch works',
        held() === 0 && display.mode === POWER_OFF && display.modes.length === 0 && !t.deaf && t.left === 1);
    setNear(false);
    display.mode = POWER_ON;

    t.alarm.set(true);
    await until(() => held() === 1);
    setNear(true);
    await until(() => display.mode === POWER_OFF);
    t.alarm.set(false);
    setNear(false);
    await settle(100);
    check('U away in the moment after: nothing lights it', display.mode === POWER_OFF);
    t.alarm.set(true);
    await until(() => display.mode === POWER_ON);
    check('U ... it rings again: lit', display.mode === POWER_ON && !t.deaf && held() === 1);
    t.unring();
    await until(() => held() === 0);
    check('U the ringing given up: the claim is given back', held() === 0 && t.alarm.handlers.size === 0);
    t.destroy();
}

// ---- V ----
{
    sensor.refuse = true;
    const t = rig();
    const call = addCall(3);
    await until(() => t.logs.length === 1);
    setNear(true);
    await settle(200);
    check('V no usable sensor: ringing leaves the panel on, touch works', display.mode === POWER_ON && !t.deaf && held() === 0);
    sensor.refuse = false;
    setNear(false);
    removeCall(call);
    const next = addCall(3);
    await until(() => held() === 1);
    setNear(true);
    await until(() => display.mode === POWER_OFF);
    Gio.bus_unown_name(names.get(SENSOR));
    sensor.claims = sensor.releases = 0;
    await until(() => display.mode === POWER_ON);
    check('V the sensor service gone while it rings: the panel is on, touch works, and ringscreen is told',
        display.mode === POWER_ON && !t.deaf && t.away === 1, `${t.away}`);
    await own(SENSOR);
    removeCall(next);
    await settle(RING_END_MS + 200);
    setNear(false);
    t.destroy();
}

// ---- W ----
{
    const lit = () => display.mode === POWER_ON && !t.deaf && t.deafened === 0;
    sensor.near = true;
    const t = rig();
    let call = addCall(3);
    await until(() => held() === 1);
    await settle(300);
    check('W it rings, and the first reading is near: lit, touch works', held() === 1 && lit(), `${display.mode} ${t.deafened}`);
    check('W ... and it is logged', t.logs.some(l => l.includes('claimed for ringing, sensor near, which does not count')),
        JSON.stringify(t.logs));
    check('W ... the power key is not taken', !t.part.wake());
    setCall(call, CALL_ACTIVE);
    await settle(300);
    check('W answered, still near: lit', held() === 1 && lit());
    removeCall(call);
    await until(() => held() === 0);
    call = addCall(CALL_DIALING);
    await until(() => held() === 1);
    await settle(300);
    check('W the next one, dialed, still near: lit', held() === 1 && lit());

    setNear(false);
    await settle(100);
    check('W far: lit', lit());
    setNear(true);
    check('W then near: dark', await until(() => display.mode === POWER_OFF) && t.deaf);
    removeCall(call);
    await until(() => display.mode === POWER_ON && held() === 0);
    call = addCall(3);
    check('W near at the next claim: dark', await until(() => display.mode === POWER_OFF) && t.deaf && held() === 1);

    Gio.bus_unown_name(names.get(SENSOR));
    sensor.claims = sensor.releases = 0;
    await until(() => display.mode === POWER_ON);
    await own(SENSOR);
    await until(() => held() === 1);
    await settle(300);
    check('W the service restarted, near: lit', held() === 1 && display.mode === POWER_ON && !t.deaf);
    setNear(false);
    await settle(100);
    setNear(true);
    check('W ... far, then near: dark', await until(() => display.mode === POWER_OFF) && t.deaf);
    removeCall(call);
    await until(() => held() === 0);
    display.mode = POWER_ON;

    // restarted while nothing is claimed
    Gio.bus_unown_name(names.get(SENSOR));
    await settle(100);
    await own(SENSOR);
    await settle(200);
    call = addCall(3);
    await until(() => held() === 1);
    await settle(300);
    check('W the service restarted between two calls, near: lit', held() === 1 && display.mode === POWER_ON && !t.deaf);
    removeCall(call);
    await until(() => held() === 0);
    setNear(false);
    t.destroy();
}

// ---- X ----
{
    display.mode = POWER_ON;
    const dark = () => until(() => display.mode === POWER_OFF && t.deaf, 1000);
    const lit = async () => {
        await until(() => display.mode === POWER_ON, 1000);
        await settle(150);
        return display.mode === POWER_ON && !t.deaf && !t.part.dark;
    };
    const t = rig({locked: false});
    await settle(200);          // the panel's state is read
    t.alarm.set(true);
    await until(() => held() === 1);
    await settle(50);
    setNear(true);
    check('X unlocked, it rings, near: lit, touch works', await lit() && t.deafened === 0 && held() === 1);
    check('X ... and it is logged', t.logs.at(-1) === 'Atoll: proximity: sensor near, which does not count unlocked while it rings',
        t.logs.at(-1));
    t.alarm.set(false);
    await settle(20);
    t.alarm.set(true);
    check('X ... also after a gap in the sound', await lit() && t.deafened === 0);
    t.lock.set(true);
    check('X locked while it rings: dark', await dark());
    t.lock.set(false);
    check('X unlocked again: lit', await lit() && t.away === 1, `${t.away}`);
    const call = addCall(CALL_ACTIVE);
    check('X a call at the ear, unlocked: dark', await dark());
    removeCall(call);
    check('X hung up while the alarm goes on: lit', await lit());
    setNear(false);
    t.alarm.set(false);
    await until(() => held() === 0);

    // a phone without a lock: no lock screen, the panel off
    setPanel(POWER_OFF);
    await settle(50);
    t.alarm.set(true);
    await until(() => held() === 1);
    setPanel(POWER_ON);         // the ringing lights it
    await settle(50);
    setNear(true);
    check('X the screen off as it begins, near: dark', await dark());
    t.alarm.set(false);
    await settle(20);
    t.alarm.set(true);
    setNear(false);
    await lit();
    setNear(true);
    check('X ... also after a gap', await dark());
    t.lock.set(true);
    t.lock.set(false);
    check('X ... until somebody unlocks: lit', await lit());
    setNear(false);
    t.alarm.set(false);
    await until(() => held() === 0);
    t.alarm.set(true);
    await until(() => held() === 1);
    setNear(true);
    check('X the next ringing, lit as it begins: lit', await lit());
    t.alarm.set(false);
    await until(() => held() === 0);
    setNear(false);
    t.destroy();
    check('X destroy(): the lock is let go', t.lock.handlers.size === 0);
}

console.log(failures ? `FAILED ${failures}` : 'ALL PASSED');
System.exit(failures ? 1 : 0);
