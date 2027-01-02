// stayawake.sh's test: shell-atoll/stayawake.js on gjs alone, on a bus of the test's own (session and system bus in one)
// with real MPRIS players and a logind that only signals; stand-ins for the clock, gnome-session, the tile, the power key
// and the lock screen.
//   A  nothing holds: the tile off, no subtitle, no icon; the power key goes to gsd-media-keys
//   B  a tap takes the inhibitor, a second tap gives it back, also one that comes before gnome-session answered
//   C  an app's suspend inhibitor: the tile stays off, the app's name is its subtitle, the icon shows; an idle-only
//      inhibitor and the part's own are no holders
//   D  logind: a "block" sleep inhibitor holds; delay, block-weak and shutdown-only ones do not
//   E  held awake, the power key is the shell's: it locks an unlocked phone and turns the lit lock screen off
//   F  gnome-session's and logind's signals read again (an installation that starts later); an older read answering late
//      loses; sessionManager and logind themselves: the inhibitor's fields, BlockInhibited and nothing else
//   G  a refused inhibit leaves the tile off, and the power key is still the shell's for the other reasons; destroy()
//      gives the hold back, also one that answers after it
//   H  several reasons, one inhibitor: given back with the last of them
//   I  a reason that lingers: held until its time is over, not longer for being ended again, for good when it is back
//   K  the charger: a reason only with the key 'nothing' and UPower's OnBattery false; the cable pulled, the key
//      changed or UPower gone end it at once, and the power key suspends again; the tile says it, and is not on for it
//   L  media without sound: a player that says it plays holds for SILENT_MS after the last sound, and again with sound or
//      when it is started anew; nothing is left behind
//   J  media: a player that plays holds; paused or stopped it lingers PAUSE_LINGER_MS, gone GONE_LINGER_MS; two players
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {APP_ID, Charger, GONE_LINGER_MS, MediaPlayers, PAUSE_LINGER_MS, REASON, SILENT_CHECK_MS, SILENT_MS,
    StayAwake, SUSPEND, holders, logind, sessionManager} from '../shell-atoll/stayawake.js';

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`TEST ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
    if (!ok)
        failures++;
}
const flush = () => new Promise(resolve => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

async function until(cond, ms = 5000) {
    for (const end = GLib.get_monotonic_time() + ms * 1000; !cond() && GLib.get_monotonic_time() < end;)
        await new Promise(resolve => GLib.timeout_add_once(GLib.PRIORITY_DEFAULT, 10, resolve));
    return cond();
}

// time as the test moves it
class Clock {
    constructor() {
        this.time = 0;
        this.timers = new Set();
    }

    now() {
        return this.time;
    }

    later(ms, callback) {
        const timer = {at: this.time + ms, callback};
        this.timers.add(timer);
        return () => this.timers.delete(timer);
    }

    async advance(ms) {
        this.time += ms;
        for (const timer of [...this.timers].filter(t => t.at <= this.time)) {
            this.timers.delete(timer);
            timer.callback();
        }
        await flush();
        await flush();
    }
}

function rig({locked = false, hookable = true, refuse = false, slowInhibit = false} = {}) {
    const t = {states: [], inhibitors: [], logind: [], calls: [], locks: 0, blanks: 0, locked, watch: null, watchLogin: null,
        power: null, restored: false, destroyed: false, nextCookie: 7, pendingInhibit: null, clock: new Clock()};
    const session = {
        inhibit: () => {
            t.calls.push(['inhibit']);
            const take = () => {
                if (refuse)
                    throw new Error('GDBus.Error: refused');
                const cookie = t.nextCookie++;
                t.inhibitors.push({appId: APP_ID, flags: SUSPEND, cookie});
                return cookie;
            };
            if (slowInhibit)
                return new Promise((resolve, reject) => (t.pendingInhibit = () => {
                    try {
                        resolve(take());
                    } catch (e) {
                        reject(e);
                    }
                }));
            return Promise.resolve().then(take);
        },
        uninhibit: async cookie => {
            t.calls.push(['uninhibit', cookie]);
            t.inhibitors = t.inhibitors.filter(i => i.cookie !== cookie);
        },
        inhibitors: async () => t.inhibitors.map(({appId, flags}) => ({appId, flags})),
        watch: callback => {
            t.watch = callback;
            return () => (t.watch = null);
        },
    };
    t.part = new StayAwake({
        makeToggle: onTap => {
            t.tap = onTap;
            return {setState: s => t.states.push(s), destroy: () => (t.destroyed = true)};
        },
        hookPowerKey: handler => {
            if (!hookable)
                return null;
            t.power = handler;
            return () => (t.restored = true);
        },
        isLocked: () => t.locked,
        lock: () => t.locks++,
        blank: () => t.blanks++,
        session,
        logind: {
            inhibitors: async () => t.logind,
            watch: callback => {
                t.watchLogin = callback;
                return () => (t.watchLogin = null);
            },
        },
        clock: t.clock,
        appName: id => ({'org.gnome.Clocks': 'Clocks'})[id] ?? id,
    });
    t.last = () => t.states.at(-1);
    t.held = () => t.inhibitors.filter(i => i.appId === APP_ID).length;
    return t;
}

// ---- A ----
{
    const t = rig();
    await flush();
    const s = t.last();
    check('A off, no holders', s.own === false && s.holders.length === 0, JSON.stringify(s));
    check('A the power key is not taken', t.power() === false && t.locks === 0);
    t.part.destroy();
}

// ---- B ----
{
    const t = rig();
    await flush();
    t.tap();
    await flush();
    await flush();
    check('B a tap holds', t.last().own === true && t.part.awake, JSON.stringify(t.last()));
    check('B one inhibitor', t.held() === 1, JSON.stringify(t.inhibitors));
    check('B its own hold is no holder', t.last().holders.length === 0, JSON.stringify(t.last()));
    t.tap();
    await flush();
    await flush();
    check('B a second tap gives it back', t.last().own === false && t.inhibitors.length === 0 &&
        t.calls.at(-1).join() === 'uninhibit,7', JSON.stringify(t.calls));
    t.part.destroy();

    const s = rig({slowInhibit: true});
    s.tap();
    s.tap();
    s.pendingInhibit();
    await flush();
    await flush();
    check('B a second tap before the answer: given back', !s.last().own && s.held() === 0 && s.calls.length === 2,
        JSON.stringify(s.calls));
    s.part.destroy();
}

// ---- C ----
{
    check('C an app by its name', holders([{appId: 'org.gnome.Clocks', flags: SUSPEND | 8}], []).join() ===
        'org.gnome.Clocks');
    check('C idle only is no holder', holders([{appId: 'org.gnome.Totem', flags: 8}], []).length === 0);
    check('C the tile\'s own is no holder', holders([{appId: APP_ID, flags: SUSPEND}], []).length === 0);
    check('C twice is once', holders([{appId: 'a', flags: 4}, {appId: 'a', flags: 12}], []).join() === 'a');
    const t = rig();
    t.inhibitors.push({appId: 'org.gnome.Clocks', reason: 'Timer', flags: SUSPEND, cookie: 1});
    t.watch();
    await flush();
    await flush();
    const s = t.last();
    check('C the tile stays off and names the app', s.own === false && s.holders.join() === 'Clocks', JSON.stringify(s));
    check('C held awake by the app', t.part.awake);
    t.tap();
    await flush();
    await flush();
    check('C a tap adds its own hold', t.last().own === true && t.last().holders.join() === 'Clocks',
        JSON.stringify(t.last()));
    t.part.destroy();
}

// ---- D ----
{
    const l = (what, mode, who) => ({what, who, why: '', mode});
    check('D block sleep holds', holders([], [l('sleep', 'block', 'Software update')]).join() === 'Software update');
    check('D shutdown:sleep block holds', holders([], [l('shutdown:sleep', 'block', 'apt')]).join() === 'apt');
    check('D delay, block-weak, shutdown and keys do not',
        holders([], [l('sleep', 'delay', 'NetworkManager'), l('sleep', 'block-weak', 'user'),
            l('shutdown', 'block', 'x'), l('handle-power-key:handle-suspend-key', 'block', 'user')]).length === 0);
}

// ---- E ----
{
    const t = rig();
    t.tap();
    await flush();
    await flush();
    check('E held: the press is the shell\'s and locks', t.power() === true && t.locks === 1, `${t.locks}`);
    t.locked = true;
    check('E on the lock screen: taken, no second lock, the panel off', t.power() === true && t.locks === 1 &&
        t.blanks === 1, `${t.locks} ${t.blanks}`);
    t.part.destroy();
    check('E destroy restores the power key', t.restored);

    const u = rig({hookable: false});
    await flush();
    check('E without the service: still a tile', u.states.length > 0);
    u.part.destroy();
}

// ---- F ----
{
    const t = rig();
    await flush();
    t.logind.push({what: 'sleep', who: 'Installer', why: '', mode: 'block'});
    t.watchLogin();
    await flush();
    await flush();
    check('F read when logind says so', t.last().holders.join() === 'Installer', JSON.stringify(t.last()));
    check('F the press does not suspend the installation', t.power() === true && t.locks === 1);

    // an older read that answers after a newer one is dropped
    let releaseOld;
    const old = new Promise(resolve => (releaseOld = resolve));
    let n = 0;
    const session = t.part._session;
    const inhibitors = session.inhibitors;
    session.inhibitors = () => n++ === 0 ? old.then(() => [{appId: 'stale', flags: SUSPEND}]) : inhibitors();
    t.part.refresh();
    t.part.refresh();
    await flush();
    await flush();
    releaseOld();
    await flush();
    await flush();
    check('F the later read wins', !t.last().holders.includes('stale'), JSON.stringify(t.last()));
    session.inhibitors = inhibitors;
    t.part.destroy();
    check('F destroy disconnects', t.watchLogin === null && t.watch === null && t.destroyed);
}

// ---- G ----
{
    const t = rig({refuse: true});
    t.tap();
    await flush();
    await flush();
    check('G refused: off', t.last().own === false && !t.part.awake);
    t.part.want('media', true);
    await flush();
    await flush();
    check('G refused for another reason: the power key is still the shell\'s', t.power() === true && t.locks === 1);
    t.part.destroy();

    const h = rig();
    h.tap();
    await flush();
    await flush();
    h.part.destroy();
    await flush();
    check('G destroy gives the hold back', h.inhibitors.length === 0 && h.calls.at(-1)[0] === 'uninhibit',
        JSON.stringify(h.calls));

    const s = rig({slowInhibit: true});
    s.tap();
    await flush();
    s.part.destroy();
    s.pendingInhibit();
    await flush();
    await flush();
    check('G a hold that answers after destroy is given back', s.inhibitors.length === 0, JSON.stringify(s.calls));
}

// ---- F, on the bus ----
const bus = () => Gio.DBusConnection.new_for_address_sync(GLib.getenv('DBUS_SESSION_BUS_ADDRESS'),
    Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, null, null);
const own = (connection, name) => new Promise(resolve =>
    Gio.bus_own_name_on_connection(connection, name, Gio.BusNameOwnerFlags.NONE, resolve, null));
{
    const service = bus();
    const calls = [];
    Gio.DBusExportedObject.wrapJSObject(`<node><interface name="org.gnome.SessionManager">
        <method name="Inhibit"><arg type="s" direction="in"/><arg type="u" direction="in"/><arg type="s" direction="in"/>
            <arg type="u" direction="in"/><arg type="u" direction="out"/></method>
        <method name="Uninhibit"><arg type="u" direction="in"/></method></interface></node>`, {
        Inhibit(...args) {
            calls.push(args.slice(0, 4));
            return 5;
        },
        Uninhibit(...args) {
            calls.push(args.slice(0, 1));
        },
    }).export(service, '/org/gnome/SessionManager');
    await own(service, 'org.gnome.SessionManager');
    await own(service, 'org.freedesktop.login1');
    await sessionManager.uninhibit(await sessionManager.inhibit());
    check('F gnome-session: shell@atoll, the suspend flag, the cookie back',
        JSON.stringify(calls) === JSON.stringify([[APP_ID, 0, REASON, SUSPEND], [5]]), JSON.stringify(calls));

    let heard = 0;
    const unwatch = logind.watch(() => heard++);
    const say = (changed, invalidated = []) => service.emit_signal(null, '/org/freedesktop/login1',
        'org.freedesktop.DBus.Properties', 'PropertiesChanged',
        new GLib.Variant('(sa{sv}as)', ['org.freedesktop.login1.Manager', changed, invalidated]));
    say({DelayInhibited: new GLib.Variant('s', 'sleep'), NCurrentInhibitors: new GLib.Variant('t', 3)});
    say({BlockInhibited: new GLib.Variant('s', 'sleep')});
    say({}, ['BlockInhibited']);
    await until(() => heard >= 2);
    check('F logind: BlockInhibited only', heard === 2, `${heard}`);
    unwatch();
    say({BlockInhibited: new GLib.Variant('s', '')});
    await sessionManager.uninhibit(1);
    await flush();
    check('F logind: not after the disconnect', heard === 2, `${heard}`);
    service.close_sync(null);
}

// ---- H ----
{
    const t = rig();
    t.part.want('media', true);
    t.part.want('hotspot', true);
    t.tap();
    await flush();
    await flush();
    check('H three reasons, one inhibitor', t.held() === 1 && t.calls.length === 1, JSON.stringify(t.calls));
    t.part.want('media', false);
    t.tap();
    await flush();
    await flush();
    check('H the hotspot still holds, the tile is off', t.held() === 1 && t.last().own === false && t.power() === true);
    t.part.want('hotspot', false);
    await flush();
    await flush();
    check('H the last one gone: given back', t.held() === 0 && t.calls.length === 2 && t.power() === false,
        JSON.stringify(t.calls));
    t.part.want('hotspot', false, 1000);
    check('H ended without having come: nothing', !t.part.awake && t.clock.timers.size === 0);
    t.part.destroy();
}

// ---- I ----
{
    const t = rig();
    t.part.want('media', true);
    await flush();
    t.part.want('media', false, 100);
    await t.clock.advance(60);
    t.part.want('media', false, 100);
    await t.clock.advance(39);
    check('I lingers: held, the power key too', t.held() === 1 && t.power() === true);
    await t.clock.advance(1);
    check('I over: given back, not longer for the second end', t.held() === 0 && t.power() === false);
    t.part.want('media', true);
    t.part.want('media', false, 100);
    t.part.want('media', false, 10);
    await t.clock.advance(10);
    check('I a shorter end wins', t.held() === 0);
    t.part.want('media', true);
    t.part.want('media', false, 100);
    t.part.want('media', true);
    await t.clock.advance(1000);
    check('I back while it lingered: held for good, no timer', t.held() === 1 && t.clock.timers.size === 0);
    t.part.want('media', false, 100);
    t.part.destroy();
    await flush();
    check('I destroy: given back, no timer', t.held() === 0 && t.clock.timers.size === 0);
}

// ---- J ----
class Player {
    constructor(name) {
        this.bus = bus();
        this.name = `org.mpris.MediaPlayer2.${name}`;
        this.status = 'Stopped';
        const state = this;
        this.object = Gio.DBusExportedObject.wrapJSObject(`<node><interface name="org.mpris.MediaPlayer2.Player">
            <property name="PlaybackStatus" type="s" access="read"/></interface></node>`, {
            get PlaybackStatus() {
                return state.status;
            },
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
{
    const wants = [];
    const last = () => JSON.stringify(wants.at(-1));
    const is = (on, ms) => () => last() === JSON.stringify([on, ms]) || (on && wants.at(-1)?.[0] === true);
    const one = new Player('one');
    one.status = 'Playing';
    await own(one.bus, one.name);
    const media = new MediaPlayers((...args) => wants.push(args));
    check('J a player that played before', await until(is(true)), last());
    one.set('Paused');
    check('J paused: lingers', await until(is(false, PAUSE_LINGER_MS)), last());
    one.set('Playing');
    check('J plays again', await until(is(true)), last());
    one.set('Stopped');
    check('J stopped, as between two tracks: lingers', await until(is(false, PAUSE_LINGER_MS)), last());

    const two = new Player('two');
    await own(two.bus, two.name);
    two.set('Playing');
    check('J a player that came later plays', await until(is(true)), last());
    one.quit();
    await until(() => media._players.size === 1);
    check('J another one gone: it still plays', is(true)(), last());
    const three = new Player('three');
    await own(three.bus, three.name);
    await until(() => media._players.size === 2);
    two.set('Paused');
    await until(is(false, PAUSE_LINGER_MS));
    three.quit();
    await until(() => media._players.size === 1);
    check('J one that never played gone: the pause goes on', is(false, PAUSE_LINGER_MS)(), last());
    const idle = new Player('idle');
    await own(idle.bus, idle.name);
    await until(() => media._players.size === 2);
    two.set('Playing');
    await until(is(true));
    two.quit();
    check('J the player gone while it played, another there: the shorter time', await until(is(false, GONE_LINGER_MS)), last());

    const four = new Player('four');
    await own(four.bus, four.name);
    await until(() => media._players.size === 2);
    media.destroy();
    const n = wants.length;
    four.set('Playing');
    await sessionManager.uninhibit(1).catch(() => {});
    await flush();
    check('J destroy: nothing more', wants.length === n && media._players.size === 0);
    four.quit();
    idle.quit();
    check('J a pause is over before gsd-power\'s 300 s, and longer than two minutes',
        PAUSE_LINGER_MS < 300000 && PAUSE_LINGER_MS >= 120000 && GONE_LINGER_MS < PAUSE_LINGER_MS);
}

// ---- L ----
{
    const t = rig();
    const time = t.clock;
    let sound = true;
    const on = () => t.part._reasons.get('media')?.until === Infinity;
    const run = async ms => {
        for (let left = ms; left > 0; left -= SILENT_CHECK_MS)
            await time.advance(Math.min(left, SILENT_CHECK_MS));
    };
    const one = new Player('silent');
    await own(one.bus, one.name);
    const media = new MediaPlayers((...args) => t.part.want('media', ...args), {sounding: () => sound, clock: time});
    one.set('Playing');
    await until(on);
    await run(8 * 3600 * 1000);
    check('L eight hours with sound: held', on() && t.part.awake);
    sound = false;
    await run(SILENT_MS - SILENT_CHECK_MS);
    check('L the sound gone for less than SILENT_MS: still held', on());
    await run(2 * SILENT_CHECK_MS);
    check('L no sound for SILENT_MS: not held, though it says it plays', !t.part.awake && one.status === 'Playing');
    check('L and the inhibitor is given back', t.inhibitors.length === 0);
    sound = true;
    await run(SILENT_CHECK_MS);
    check('L the sound is back: held', on());
    sound = false;
    await run(SILENT_MS + SILENT_CHECK_MS);
    check('L gone again: not held', !t.part.awake);
    one.set('Paused');
    await until(() => media._heard === null);
    check('L the pause of a silent one does not hold', !t.part.awake);
    check('L nothing is looked at while nothing plays', time.timers.size === 0);
    one.set('Playing');
    check('L started anew: held, before any sound', await until(on));
    media.destroy();
    check('L destroy leaves no timer', media._cancelCheck === null && time.timers.size === 0,
        `${time.timers.size}`);
    t.part.destroy();
    one.quit();
    check('L a hole shorter than gsd-power\'s 300 s', SILENT_MS < 300000 && SILENT_CHECK_MS < SILENT_MS);
}

// ---- K ----
{
    // GNOME's key, without its schema
    const settings = {
        value: 'nothing', callback: null,
        get_string(key) {
            return key === 'sleep-inactive-ac-type' ? this.value : '';
        },
        connect(signal, callback) {
            this.callback = callback;
            return signal === 'changed::sleep-inactive-ac-type' ? 1 : 0;
        },
        disconnect(id) {
            this.callback = id === 1 ? null : this.callback;
        },
        set(value) {
            this.value = value;
            this.callback?.();
        },
    };
    const t = rig();
    const wants = [];
    const make = () => new Charger(on => {
        wants.push(on);
        t.part.want('charger', on);
    }, settings);
    const charger = make();
    await until(() => charger._proxy);
    check('K no UPower: no reason', charger._proxy && !t.part.awake && wants.length === 0);

    const service = bus();
    let onBattery = false;
    const object = Gio.DBusExportedObject.wrapJSObject(`<node><interface name="org.freedesktop.UPower">
        <property name="OnBattery" type="b" access="read"/></interface></node>`, {
        get OnBattery() {
            return onBattery;
        },
    });
    const cable = plugged => {
        onBattery = !plugged;
        object.emit_property_changed('OnBattery', new GLib.Variant('b', onBattery));
        object.flush();
    };
    object.export(service, '/org/freedesktop/UPower');
    await own(service, 'org.freedesktop.UPower');
    check('K UPower came later, plugged in: held', await until(() => t.held() === 1) && t.part.awake);
    check('K the tile says so and is not on', t.last().charger === true && t.last().own === false &&
        t.last().holders.length === 0, JSON.stringify(t.last()));
    check('K the power key locks', t.power() === true && t.locks === 1);
    cable(false);
    check('K the cable pulled: given back, with no linger', await until(() => t.held() === 0 && !t.part.awake) &&
        t.clock.timers.size === 0 && t.last().charger === false, JSON.stringify(t.last()));
    check('K the power key suspends again', t.power() === false && t.locks === 1);
    cable(true);
    check('K plugged in again: held', await until(() => t.held() === 1));
    settings.set('suspend');
    await flush();
    await flush();
    check('K the key at suspend: given back', t.held() === 0 && t.power() === false);
    settings.set('nothing');
    await flush();
    await flush();
    check('K the key at nothing: held', t.held() === 1 && t.power() === true);
    t.tap();
    cable(false);
    await until(() => t.last().charger === false);
    check('K the cable pulled, the tile on: still held', t.held() === 1 && t.last().own === true && t.power() === true);
    t.tap();
    cable(true);
    await until(() => t.last().charger);
    service.close_sync(null);
    check('K UPower gone: no reason', await until(() => !t.part.awake));
    const n = wants.length;
    charger.destroy();
    check('K destroy: nothing connected', settings.callback === null && charger._proxy === null);
    make().destroy();
    await flush();
    check('K destroyed before UPower answered: nothing', wants.length === n && settings.callback === null);
    t.part.destroy();
}

console.log(failures === 0 ? 'TEST ALL PASSED' : `TEST ${failures} FAILED`);
imports.system.exit(failures === 0 ? 0 : 1);
