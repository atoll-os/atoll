// callpause-test.js: shell-atoll/callpause.js with real MPRIS players on the bus, stand-ins for ModemManager and GNOME
// Calls, and a clock the test turns.
//   A  a call rings in: the player that plays gets Pause, once, and no other method; one that was paused or stopped gets
//      nothing. Answered and over: after the delay Play, once, for the one that was paused
//   B  declined or missed; an outgoing call; a call made but not dialed, and one that is terminated and still listed
//   C  touched during the call: played and paused, played on, stopped: no Play after it
//   D  started during the call: stays on, also as a second call waits
//   E  two players; one goes during the call
//   F  a second call waits, the first ends; a call at once after the last one: nothing plays in between
//   G  slow players: "Playing" for a while after Pause; paused only after the call; never; asked to play on, and the
//      next call is there before it plays
//   H  CanPause false: left alone; a player that refuses
//   I  the part starts during a call: nothing is paused, and nothing plays after it; destroyed in a call: nothing plays
//   K  a call without a modem, from GNOME Calls alone; both services with the same call; Calls gone in the call
//   M  where it played: paused on headphones that are gone after the call: not over the loudspeaker; back a little later,
//      or another one: plays on; paused on the loudspeaker: plays on in any case; the card's outputs in a call do not
//      count; no mixer
//   L  the phone is held awake from the pause until it plays on
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

import {ANSWER_MS, CALLS, CALLS_CALL, CALLS_PATH, CallPause, OUTPUT_WAIT_MS, RESUME_DELAY_MS, appCalls, ringingCalls}
    from '../shell-atoll/callpause.js';
import {MM, MM_CALL, MM_PATH} from '../shell-atoll/proximity.js';
import {MediaPlayers} from '../shell-atoll/stayawake.js';

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`TEST ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
    if (!ok)
        failures++;
}
const settle = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));
async function until(cond, ms = 3000) {
    const end = GLib.get_monotonic_time() + ms * 1000;
    while (!cond() && GLib.get_monotonic_time() < end)
        await settle(5);
    return cond();
}
const connect = () => Gio.DBusConnection.new_for_address_sync(GLib.getenv('DBUS_SESSION_BUS_ADDRESS'),
    Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, null, null);
const own = (bus, name) => new Promise(resolve => Gio.bus_own_name_on_connection(bus, name,
    Gio.BusNameOwnerFlags.NONE, resolve, null));

class Player {
    constructor(name, {canPause = true} = {}) {
        this.bus = connect();
        this.name = `org.mpris.MediaPlayer2.${name}`;
        this.status = 'Stopped';
        this.asked = [];
        this.auto = true;               // does what it is asked at once
        this.refuse = false;
        const method = (m, status) => (_args, invocation) => {
            this.asked.push(m);
            if (this.refuse) {
                invocation.return_dbus_error('org.mpris.Error', 'no');
                return;
            }
            invocation.return_value(null);
            if (this.auto && status)
                this.set(status);
        };
        const state = this;
        this.object = Gio.DBusExportedObject.wrapJSObject(`<node><interface name="org.mpris.MediaPlayer2.Player">
            <method name="Pause"/><method name="Play"/><method name="PlayPause"/><method name="Stop"/>
            <property name="CanPause" type="b" access="read"/>
            <property name="PlaybackStatus" type="s" access="read"/></interface></node>`, {
            get PlaybackStatus() {
                return state.status;
            },
            CanPause: canPause,
            PauseAsync: method('Pause', 'Paused'),
            PlayAsync: method('Play', 'Playing'),
            PlayPauseAsync: method('PlayPause'),
            StopAsync: method('Stop', 'Stopped'),
        });
        this.object.export(this.bus, '/org/mpris/MediaPlayer2');
    }

    set(status) {
        this.status = status;
        this.object.emit_property_changed('PlaybackStatus', new GLib.Variant('s', status));
        this.object.flush();
    }

    quit() {
        this.bus.close_sync(null);
    }
}

// a service with an ObjectManager of calls
class Service {
    constructor(name, root, iface, type) {
        Object.assign(this, {name, root, iface, type, bus: connect(), calls: new Map(), next: 0});
        this.om = Gio.DBusExportedObject.wrapJSObject(`<node><interface name="org.freedesktop.DBus.ObjectManager">
            <method name="GetManagedObjects"><arg type="a{oa{sa{sv}}}" direction="out"/></method>
            <signal name="InterfacesAdded"><arg type="o"/><arg type="a{sa{sv}}"/></signal>
            <signal name="InterfacesRemoved"><arg type="o"/><arg type="as"/></signal></interface></node>`, {
            GetManagedObjects: () => new GLib.Variant('(a{oa{sa{sv}}})', [Object.fromEntries([...this.calls]
                .map(([path, state]) => [path, this._ifaces(state)]))]),
        });
        this.om.export(this.bus, root);
    }

    _ifaces(state) {
        return {[this.iface]: {State: new GLib.Variant(this.type, state)}};
    }

    add(state) {
        const path = `${this.root}/Call/${++this.next}`;
        this.calls.set(path, state);
        this.om.emit_signal('InterfacesAdded', new GLib.Variant('(oa{sa{sv}})', [path, this._ifaces(state)]));
        return path;
    }

    set(path, state) {
        this.calls.set(path, state);
        this.bus.emit_signal(null, path, 'org.freedesktop.DBus.Properties', 'PropertiesChanged',
            new GLib.Variant('(sa{sv}as)', [this.iface, {State: new GLib.Variant(this.type, state)}, []]));
    }

    remove(path) {
        this.calls.delete(path);
        this.om.emit_signal('InterfacesRemoved', new GLib.Variant('(oas)', [path, [this.iface]]));
    }
}

class Clock {
    constructor() {
        this.t = 0;
        this.timers = new Set();
    }

    later(ms, callback) {
        const timer = {at: this.t + ms, callback};
        this.timers.add(timer);
        return () => this.timers.delete(timer);
    }

    advance(ms) {
        const end = this.t + ms;
        for (;;) {
            const [next] = [...this.timers].filter(t => t.at <= end).sort((a, b) => a.at - b.at);
            if (!next)
                break;
            this.timers.delete(next);
            this.t = next.at;
            next.callback();
        }
        this.t = end;
    }
}

const RINGING_IN = 3, ACTIVE = 4, HELD = 5, WAITING = 6, OVER = 7;
const modem = new Service(MM, MM_PATH, MM_CALL, 'i');
await own(modem.bus, MM);

// what the part under test sees is in: the signals sent so far, and what it sent back
const idle = () => settle(60);

async function rig(...names) {
    const t = {clock: new Clock(), players: {}, holds: []};
    for (const [name, status, options] of names) {
        const p = t.players[name] = new Player(name, options);
        p.status = status;
        await own(p.bus, p.name);
    }
    t.media = new MediaPlayers(() => {});
    t.calls = [ringingCalls(), appCalls()];
    t.output = {
        now: null, handlers: new Set(),
        onChanged(callback) {
            this.handlers.add(callback);
            return () => this.handlers.delete(callback);
        },
        set(now) {
            this.now = now;
            this.handlers.forEach(h => h());
        },
    };
    t.start = () => new CallPause({calls: t.calls, players: t.media, output: t.output, hold: on => t.holds.push(on), clock: t.clock});
    t.part = t.start();
    await until(() => names.every(([n]) => t.media.get(t.players[n].name, 'PlaybackStatus')));
    await Promise.all(t.calls.map(c => c.ready));
    await idle();
    t.asked = () => names.map(([n]) => `${n}:${t.players[n].asked.join('+')}`).join(' ');
    // the last call is over and the delay too
    t.after = async () => {
        await idle();
        t.clock.advance(RESUME_DELAY_MS);
        await idle();
    };
    t.end = async () => {
        t.part.destroy();
        t.calls.forEach(c => c.destroy());
        t.media.destroy();
        [...modem.calls.keys()].forEach(path => modem.remove(path));
        Object.values(t.players).forEach(p => p.bus.is_closed() || p.quit());
        await idle();
    };
    return t;
}
const is = (t, name, want) => check(name, t.asked() === want, `${t.asked()} (want ${want})`);

// ---- A, L ----
{
    const t = await rig(['pod', 'Playing'], ['old', 'Paused'], ['off', 'Stopped']);
    check('L nothing is held before a call', !t.holds.length);
    const call = modem.add(RINGING_IN);
    await idle();
    is(t, 'A it rings: Pause for the one that plays', 'pod:Pause old: off:');
    check('L held awake', t.holds.at(-1) === true);
    modem.set(call, ACTIVE);
    await idle();
    t.clock.advance(3600 * 1000);
    await idle();
    is(t, 'A an hour of call: nothing more', 'pod:Pause old: off:');
    check('L held awake still', t.holds.at(-1) === true);
    modem.set(call, OVER);
    await idle();
    t.clock.advance(RESUME_DELAY_MS - 1);
    await idle();
    is(t, 'A over: not before the delay', 'pod:Pause old: off:');
    t.players.pod.auto = false;
    t.clock.advance(1);
    await idle();
    is(t, 'A plays on, that one alone', 'pod:Pause+Play old: off:');
    check('L held until it plays', t.holds.at(-1) === true);
    t.players.pod.set('Playing');
    await idle();
    check('L and no longer', t.holds.at(-1) === false);
    modem.remove(call);
    await t.after();
    is(t, 'A the call taken off the list: nothing more', 'pod:Pause+Play old: off:');
    await t.end();
}

// ---- B ----
for (const [name, states] of [['declined or missed', [RINGING_IN, OVER]], ['ringing out, not answered', [0, 1, 2, OVER]]]) {
    const t = await rig(['pod', 'Playing']);
    const call = modem.add(states[0]);
    await idle();
    if (!states[0])
        is(t, 'B a call made and not dialed is none', 'pod:');
    for (const s of states.slice(1, -1)) {
        modem.set(call, s);
        await idle();
    }
    is(t, `B ${name}: paused`, 'pod:Pause');
    modem.set(call, states.at(-1));
    await t.after();
    is(t, `B ${name}: plays on, the call still listed`, 'pod:Pause+Play');
    await t.end();
}

// ---- C ----
for (const [name, touches, still] of [['played and paused', ['Playing', 'Paused'], false], ['played on', ['Playing'], true],
    ['stopped', ['Stopped'], false], ['stopped, then paused', ['Stopped', 'Paused'], false]]) {
    const t = await rig(['pod', 'Playing']);
    const call = modem.add(RINGING_IN);
    await idle();
    for (const s of touches) {
        t.players.pod.set(s);
        await idle();
    }
    is(t, `C ${name} in the call: left alone`, 'pod:Pause');
    check(`C ${name}: no longer held awake for it`, t.holds.at(-1) === false);
    modem.set(call, OVER);
    await t.after();
    is(t, `C ${name}: no Play after it`, 'pod:Pause');
    check(`C ${name}: as the person left it`, (t.players.pod.status === 'Playing') === still);
    await t.end();
}

// ---- D ----
{
    const t = await rig(['pod', 'Playing'], ['web', 'Paused']);
    const call = modem.add(RINGING_IN);
    await idle();
    modem.set(call, ACTIVE);
    t.players.web.set('Playing');
    await idle();
    const second = modem.add(WAITING);
    await idle();
    is(t, 'D started in the call, a second one waits: stays on', 'pod:Pause web:');
    modem.set(second, OVER);
    modem.set(call, OVER);
    await t.after();
    is(t, 'D and after it', 'pod:Pause+Play web:');
    await t.end();
}

// ---- E ----
{
    const t = await rig(['one', 'Playing'], ['two', 'Playing'], ['three', 'Playing']);
    const call = modem.add(RINGING_IN);
    await idle();
    is(t, 'E all that play are paused', 'one:Pause two:Pause three:Pause');
    t.players.one.quit();
    t.players.two.set('Playing');
    t.players.two.set('Paused');
    await idle();
    check('E one gone, one touched: still held awake for the third', t.holds.at(-1) === true);
    modem.set(call, OVER);
    await t.after();
    is(t, 'E one gone, one touched: the third plays on', 'one:Pause two:Pause three:Pause+Play');
    check('E let go of', t.holds.at(-1) === false && t.part._held.size === 0);
    await t.end();
}
{
    const t = await rig(['pod', 'Playing']);
    const call = modem.add(RINGING_IN);
    await idle();
    t.players.pod.quit();
    await idle();
    check('E the only one gone: nothing held', t.holds.at(-1) === false && t.part._held.size === 0);
    const again = new Player('pod');    // the same app, opened anew: it is not the one that was paused
    again.status = 'Paused';
    await own(again.bus, again.name);
    await idle();
    modem.set(call, OVER);
    await t.after();
    check('E the app opened anew does not play', again.asked.join() === '', again.asked.join());
    again.quit();
    await t.end();
}

// ---- F ----
{
    const t = await rig(['pod', 'Playing']);
    const first = modem.add(ACTIVE);
    await idle();
    const second = modem.add(WAITING);
    await idle();
    modem.set(first, HELD);
    modem.set(second, ACTIVE);
    await idle();
    modem.set(second, OVER);
    await t.after();
    is(t, 'F the first call is held yet: paused', 'pod:Pause');
    modem.set(first, OVER);
    await idle();
    t.clock.advance(RESUME_DELAY_MS - 1);
    const third = modem.add(RINGING_IN);
    await idle();
    t.clock.advance(RESUME_DELAY_MS * 2);
    await idle();
    is(t, 'F the next call within the delay: still paused, not asked again', 'pod:Pause');
    modem.set(third, OVER);
    await t.after();
    is(t, 'F after the last one it plays on', 'pod:Pause+Play');
    const fourth = modem.add(RINGING_IN);
    await idle();
    modem.set(fourth, OVER);
    await idle();
    t.clock.advance(RESUME_DELAY_MS - 1);
    const fifth = modem.add(RINGING_IN);
    await idle();
    modem.set(fifth, OVER);
    await idle();
    t.clock.advance(RESUME_DELAY_MS - 1);
    await idle();
    is(t, 'F the delay counts from the last call', 'pod:Pause+Play+Pause');
    await t.end();
}

// ---- G ----
{
    const t = await rig(['pod', 'Playing']);
    const {pod} = t.players;
    pod.auto = false;
    const call = modem.add(RINGING_IN);
    await idle();
    pod.set('Playing');                 // says so again, for a new position or title
    await idle();
    pod.set('Paused');
    await idle();
    modem.set(call, OVER);
    await t.after();
    is(t, 'G "Playing" after Pause is not the person: plays on', 'pod:Pause+Play');
    await t.end();
}
{
    const t = await rig(['pod', 'Playing']);
    t.players.pod.auto = false;
    const call = modem.add(RINGING_IN);
    await idle();
    modem.set(call, OVER);
    await t.after();
    is(t, 'G over before it paused: no Play yet', 'pod:Pause');
    t.players.pod.set('Paused');
    await idle();
    is(t, 'G it pauses after the call: plays on', 'pod:Pause+Play');
    await t.end();
}
{
    const t = await rig(['pod', 'Playing']);
    t.players.pod.auto = false;
    const call = modem.add(RINGING_IN);
    await idle();
    t.clock.advance(ANSWER_MS);
    check('G it never pauses: not ours', t.part._held.size === 0 && t.holds.at(-1) === false);
    t.players.pod.set('Paused');        // the person, a minute later
    await idle();
    modem.set(call, OVER);
    await t.after();
    is(t, 'G paused by the person then: no Play', 'pod:Pause');
    await t.end();
}
{
    const t = await rig(['pod', 'Playing']);
    const {pod} = t.players;
    const call = modem.add(RINGING_IN);
    await idle();
    pod.auto = false;
    modem.set(call, OVER);
    await t.after();
    const next = modem.add(RINGING_IN);
    await idle();
    is(t, 'G asked to play on as the next call comes: Pause again', 'pod:Pause+Play+Pause');
    pod.set('Playing');
    pod.set('Paused');
    await idle();
    modem.set(next, OVER);
    await t.after();
    is(t, 'G and plays on after that one', 'pod:Pause+Play+Pause+Play');
    t.clock.advance(ANSWER_MS);
    check('G it never plays: let go of', t.part._held.size === 0 && t.holds.at(-1) === false);
    await t.end();
}

// ---- H ----
{
    const t = await rig(['radio', 'Playing', {canPause: false}], ['no', 'Playing']);
    t.players.no.refuse = true;
    const call = modem.add(RINGING_IN);
    await idle();
    is(t, 'H CanPause false gets nothing', 'radio: no:Pause');
    check('H one that refuses is not ours', t.part._held.size === 0 && t.holds.at(-1) === false);
    modem.set(call, OVER);
    await t.after();
    is(t, 'H and no Play after it', 'radio: no:Pause');
    await t.end();
}

// ---- I ----
{
    const t = await rig(['pod', 'Playing'], ['web', 'Paused']);
    const call = modem.add(RINGING_IN);
    await idle();
    is(t, 'I a call', 'pod:Pause web:');
    t.part.destroy();                   // the shell is gone, and comes back in the call
    check('I destroyed in the call: let go of', t.holds.at(-1) === false && t.clock.timers.size === 0);
    t.players.web.set('Playing');
    t.calls.forEach(c => c.destroy());
    t.calls = [ringingCalls(), appCalls()];
    t.part = t.start();
    await Promise.all(t.calls.map(c => c.ready));
    await idle();
    is(t, 'I started in a call: nothing is paused', 'pod:Pause web:');
    modem.set(call, OVER);
    await t.after();
    is(t, 'I and nothing plays on after it', 'pod:Pause web:');
    modem.add(RINGING_IN);
    await idle();
    is(t, 'I the next call is an ordinary one', 'pod:Pause web:Pause');
    await t.end();
}
{
    const t = await rig(['pod', 'Playing']);
    const call = modem.add(RINGING_IN);
    await idle();
    modem.set(call, OVER);
    await idle();
    t.part.destroy();
    check('I destroyed in the delay: no timer left', t.clock.timers.size === 0);
    t.clock.advance(RESUME_DELAY_MS);
    await idle();
    is(t, 'I destroyed in the delay: no Play', 'pod:Pause');
    await t.end();
}

// ---- K ----
{
    const INCOMING = 5, TALKING = 1, DISCONNECTED = 7;
    const app = new Service(CALLS, CALLS_PATH, CALLS_CALL, 'u');
    const t = await rig(['pod', 'Playing']);
    await own(app.bus, CALLS);          // Calls comes later than the shell
    await idle();
    const sip = app.add(INCOMING);
    await idle();
    is(t, 'K a call from Calls alone: paused', 'pod:Pause');
    app.set(sip, TALKING);
    await t.after();
    is(t, 'K answered: paused still', 'pod:Pause');
    app.set(sip, DISCONNECTED);
    await t.after();
    is(t, 'K over: plays on', 'pod:Pause+Play');
    app.remove(sip);

    const [a, m] = [app.add(INCOMING), modem.add(RINGING_IN)];
    await idle();
    is(t, 'K the same call from both: one Pause', 'pod:Pause+Play+Pause');
    modem.set(m, OVER);
    await t.after();
    is(t, 'K over in one of them: paused still', 'pod:Pause+Play+Pause');
    app.remove(a);
    await t.after();
    is(t, 'K over in both: plays on', 'pod:Pause+Play+Pause+Play');

    app.add(INCOMING);
    await idle();
    app.bus.close_sync(null);
    await t.after();
    is(t, 'K Calls gone in a call: over', 'pod:Pause+Play+Pause+Play+Pause+Play');
    await t.end();
}

// ---- M ----
// before: the outputs up to the call; during: in it; after: [ms after the delay, output]; plays: ms after the delay, or null
for (const [name, before, during, after, plays] of [
    ['headphones gone', ['outside'], ['inside'], [], null],
    ['headphones gone, no output yet', ['outside'], ['unknown'], [], null],
    ['headphones there all the time', ['outside'], [], [], 0],
    ['headphones back in the call', ['outside'], ['unknown', 'inside', 'outside'], [], 0],
    ['headphones back a little after it', ['outside'], ['unknown'], [[1000, 'inside'], [3000, 'outside']], 3000],
    ['headphones back too late', ['outside'], ['inside'], [[OUTPUT_WAIT_MS + 1000, 'outside']], null],
    ['the call\'s outputs come before the call', ['outside', 'unknown'], ['inside'], [], null],
    ['the loudspeaker', ['inside'], ['unknown', 'inside'], [], 0],
    ['the loudspeaker, no output yet', ['inside'], ['unknown'], [], 0],
    ['the loudspeaker, headphones since', ['inside'], ['outside'], [], 0],
    ['headphones, then the loudspeaker before the call', ['outside', 'inside'], [], [], 0],
    ['no mixer', [], [], [], 0],
    ['no mixer until the call', [], ['inside'], [], 0],
    ['headphones, the mixer gone since', ['outside'], [null], [], OUTPUT_WAIT_MS],
    ['headphones, the mixer starts anew after it', ['outside'], [null], [[1000, 'inside']], null],
]) {
    const t = await rig(['pod', 'Playing']);
    before.forEach(o => t.output.set(o));
    const call = modem.add(RINGING_IN);
    await idle();
    during.forEach(o => t.output.set(o));
    modem.set(call, OVER);
    await idle();
    t.clock.advance(RESUME_DELAY_MS - 1);
    await idle();
    is(t, `M ${name}: not before the delay`, 'pod:Pause');
    t.clock.advance(1);
    await idle();
    let at = 0, played = t.players.pod.asked.length > 1 ? 0 : null;
    for (const [ms, output] of [...after, [OUTPUT_WAIT_MS - 1], [OUTPUT_WAIT_MS], [OUTPUT_WAIT_MS * 3]].sort((a, b) => a[0] - b[0])) {
        t.clock.advance(ms - at);
        at = ms;
        if (output)
            t.output.set(output);
        await idle();
        if (played === null && t.players.pod.asked.length > 1)
            played = ms;
    }
    check(`M ${name}: ${plays === null ? 'stays paused' : 'plays on'}`, played === plays &&
        t.asked() === (plays === null ? 'pod:Pause' : 'pod:Pause+Play'), `${played} (want ${plays}) ${t.asked()}`);
    check(`M ${name}: let go of`, t.holds.at(-1) === false && t.part._held.size === 0);
    await t.end();
}
{
    const t = await rig(['pod', 'Playing']);
    t.output.set('outside');
    const call = modem.add(RINGING_IN);
    await idle();
    t.output.set('inside');
    modem.set(call, OVER);
    await t.after();
    check('M the wait for headphones: held awake', t.holds.at(-1) === true);
    const next = modem.add(RINGING_IN);
    await idle();
    t.clock.advance(OUTPUT_WAIT_MS);
    t.output.set('outside');
    await idle();
    is(t, 'M a call in the wait: still paused', 'pod:Pause');
    modem.set(next, OVER);
    await t.after();
    is(t, 'M and after it on the headphones again', 'pod:Pause+Play');
    await t.end();
}
{
    const t = await rig(['pod', 'Playing']);
    t.part.destroy();
    t.output.now = 'outside';           // the headphones were there before the part
    t.part = t.start();
    await idle();
    const call = modem.add(RINGING_IN);
    await idle();
    t.output.set('inside');
    modem.set(call, OVER);
    await t.after();
    t.clock.advance(OUTPUT_WAIT_MS);
    await idle();
    is(t, 'M headphones from before the part, gone: stays paused', 'pod:Pause');
    await t.end();
}
{
    const t = await rig(['pod', 'Playing']);
    t.output.set('outside');
    const call = modem.add(RINGING_IN);
    await idle();
    t.players.pod.auto = false;
    modem.set(call, OVER);
    await t.after();
    t.output.set('inside');             // gone before it plays, and the next call
    const next = modem.add(RINGING_IN);
    await idle();
    t.players.pod.set('Playing');
    t.players.pod.set('Paused');
    await idle();
    modem.set(next, OVER);
    await t.after();
    t.part.destroy();
    check('M destroyed in the wait: no timer left', t.clock.timers.size === 0 && t.output.handlers.size === 0);
    is(t, 'M asked to play on as the next call comes: it is still the headphones\'', 'pod:Pause+Play+Pause');
    await t.end();
}

console.log(failures ? `${failures} failed` : 'all ok');
System.exit(failures ? 1 : 0);
