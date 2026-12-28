// The screen goes dark at the ear during a call and comes back away from it, as on Android and iOS, and touch does
// nothing in between: a cheek must not hang up, mute or open anything. The same while it rings, a call or an alarm, and
// something is near: in a pocket the cloth must not answer, decline or snooze.
//
// This is the session's job, not an app's: GNOME Calls does not look at the proximity sensor (owner's test call on the
// 6T, 2026-12-16), and a later own call app would not either. Here it works for every app that makes a call.
//
// What it reads:
// - the call: ModemManager's org.freedesktop.ModemManager1.Call objects on the system bus. Their State says dialing,
//   ringing out or active, whoever placed the call (Calls, a later app, mmcli); the app's own state is not needed. A
//   held, waiting or terminated call does not count: the phone is not at the ear for those;
// - what rings: the sources ringscreen.js hands in with watchRinging(), a call that rings in and the sound of an alarm or
//   a timer. The speaker does not count then: it is what rings;
// - the sensor: iio-sensor-proxy (net.hadess.SensorProxy, system bus). ClaimProximity is asked only while a call is
//   active or it rings, because a claim keeps the sensor (and the DSP behind it) running; ReleaseProximity when that
//   ends. There is one claim for both: when the ringing stops it is kept for RING_END_MS, with the screen as it is,
//   because the app and ModemManager do not tell of an answered call at the same moment. The
//   claim is bound to the shell's bus connection, so a crashed shell keeps nothing. polkit allows the claim only to
//   an active local session (net.hadess.SensorProxy.claim-sensor): the shell is one, an ssh login is not;
// - the speaker: the profile of the sound card, through the shell's own mixer. With the speaker on the phone is held
//   away from the head, and the screen stays on. GNOME Calls (Atoll's, since 51.1-1+atoll2) switches the card between
//   "Voice Call (Earpiece, Mic)" and "Voice Call (Mic, Speaker)" itself, through WirePlumber, and callaudiod does not
//   notice. Where no card is in a call's profile, callaudiod's SpeakerState (org.mobian_project.CallAudio, session bus)
//   is asked: it is right on a phone whose speaker is a port and not a profile. A connected headset is NOT covered.
//
// What it does when near: the panel is turned off (org.gnome.Mutter.DisplayConfig PowerSaveMode 3, the way
// gnome-settings-daemon blanks it) and the touchscreen is made deaf (the `screen` the extension hands in takes the
// touch and pointer events). Away again: the panel on, the events let through. The lock screen is not touched:
// a locked phone stays locked, the shield is what shows when the panel comes back, and nothing here unlocks, shows or
// hides it. The panel is turned on again only if this part turned it off and it is still off: a panel that something
// else blanked (the power key, the idle timeout) stays as it is. A panel that something turns on while it is to be dark
// (gnome-settings-daemon, for a touch or a volume key) is turned off again.
//
// It stops ringing while the phone is near: on the lock screen the panel stays off, as after the power key, for nobody
// looks at it and gnome-settings-daemon, which counts it as off, would leave it on for good (`screen.leave()`).
//
// The power key turns the screen back on while it is dark at the ear, as on Android: wake() restores it, and near is
// then ignored until the sensor reports far once; the next near darkens the screen again. Before, a press went to the
// power key part (powerkey.js), which asked gsd-power for the panel while this part still held it dark: the owner's
// call on the 6T (2026-12-18 14:14:13) stayed black for about 20 s, held away from the ear, and two presses
// (14:14:26, 14:14:29) changed nothing. Each sensor reading and each change of the screen is logged, one line each,
// because that journal could not tell whether the sensor said near for those 20 s or the panel failed to come back.
// The press turns the panel on also when something else had turned it off before the ear did (the power key itself, a
// moment earlier): restore() leaves such a panel off, and the owner's call on the 6T (2026-12-19 10:36:12) stayed dark
// after the press, with "screen on" in the journal.
//
// iio-sensor-proxy going away during a call (a crash, a restart) takes the claim with it, and no reading comes any more:
// the screen comes back at once, and the sensor is claimed again when the service is back and the call still on.
//
// While it rings near counts only where the phone may be in a pocket: with the lock screen up, whatever it was as the
// ringing began, or with the screen off then. Unlocked and lit it is in somebody's hand, and what is near is a finger at
// the top edge: an alarm's sound tried out in GNOME Clocks turned the screen off six times under one (the 6T, 2026-12-28).
// So unlocking ends it, and locking, which the power key does, begins it. A phone put into a pocket unlocked and lit is
// not guarded until it locks itself. A call at the ear is another matter: near counts there, locked or not.
//
// Near counts only once the sensor has read far since its service started. The 6T's said near at the first claims after a
// restart, also where nothing can have been in front of it, and was right after its first far (its journal, 2026-12-26
// to 28: a call rang for 22 s with the screen dark and deaf, and was missed). That near is the sensor core's own first
// report: iio-sensor-proxy begins with far, and answers a claim only after a report. So nothing here tells it from a
// true one. Until then the screen stays as without a sensor: cloth or a cheek may touch it in the first call after a
// restart, if the phone is near something from the claim on. The same for a call that is dialed or answered: whoever
// does that looks at the screen, and needs it to hang up. A sensor that is right reads far then, and counts at once.
//
// A phone without a usable sensor is left alone: no HasProximity, no iio-sensor-proxy, or a refused claim make the
// part inert for that call, with ONE log line per reason, not one per call. The next call asks again, so a sensor that
// shows up later is used.
//
// Not covered: a headset (see above), the dim of the idle timeout during a long call, and a call that ModemManager does
// not know (VoIP in an app; its ringing is, with GNOME Calls). A thumb over the sensor while it rings looks like a pocket:
// the screen is dark until the thumb is away. A tap that the thumb has begun in an app's window still counts there.
import {timeout} from './powerkey.js';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const MM = 'org.freedesktop.ModemManager1';
export const MM_PATH = '/org/freedesktop/ModemManager1';
export const MM_CALL = 'org.freedesktop.ModemManager1.Call';
// MMCallState: dialing, ringing out and active mean the phone is at the ear
export const CALL_DIALING = 1;
export const CALL_RINGING_OUT = 2;
export const CALL_ACTIVE = 4;
export const AT_THE_EAR = [CALL_DIALING, CALL_RINGING_OUT, CALL_ACTIVE];
// a call there is, also one that rings in (3), is held (5) or waits (6): not unknown (0, made and not yet dialed) and
// not terminated (7), which stays in ModemManager's list until the app deletes it
export const ANY_CALL = [CALL_DIALING, CALL_RINGING_OUT, 3, CALL_ACTIVE, 5, 6];

export const SENSOR = 'net.hadess.SensorProxy';
export const SENSOR_PATH = '/net/hadess/SensorProxy';
export const CALLAUDIO = 'org.mobian_project.CallAudio';
export const CALLAUDIO_PATH = '/org/mobian_project/CallAudio';
// callaudiod's SpeakerState: 1 is on (its libcallaudio enum; 0 was read on the 6T with no call)
export const SPEAKER_ON = 1;
export const DISPLAY = 'org.gnome.Mutter.DisplayConfig';
export const DISPLAY_PATH = '/org/gnome/Mutter/DisplayConfig';
export const POWER_ON = 0;
export const POWER_OFF = 3;
// how long the claim outlives the ringing, for the call that was answered to become active
export const RING_END_MS = 1500;

function call(bus, name, path, iface, method, args, type, flags = Gio.DBusCallFlags.NONE) {
    return new Promise((resolve, reject) => bus.call(name, path, iface, method, args,
        type ? new GLib.VariantType(type) : null, flags, -1, null, (b, res) => {
            try {
                resolve(b.call_finish(res).deepUnpack());
            } catch (e) {
                reject(e);
            }
        }));
}

const plain = v => v instanceof GLib.Variant ? v.deepUnpack() : v;

// The calls ModemManager has: `active` is true while one of them is at the ear, or in one of the `states` asked for.
// callback() whenever that changes. `ready` resolves once the calls there were at the start are read. Another service
// with an ObjectManager of calls that have a State can be read the same way (path, iface: callpause.js)
export class ModemCalls {
    constructor(bus = Gio.DBus.system, name = MM, {states = AT_THE_EAR, path: root = MM_PATH, iface: callIface = MM_CALL} = {}) {
        this._bus = bus;
        this._name = name;
        this._counted = states;
        this._root = root;
        this._iface = callIface;
        this._states = new Map();       // object path => MMCallState
        this._handlers = new Set();
        this._active = false;
        this._destroyed = false;
        const sub = (iface, member, path, arg0, handler) => bus.signal_subscribe(name, iface, member, path, arg0,
            Gio.DBusSignalFlags.NONE, (_c, _s, objectPath, _i, _m, params) => handler(objectPath, params.deepUnpack()));
        this._subs = [
            sub('org.freedesktop.DBus.ObjectManager', 'InterfacesAdded', root, null, (_p, [path, ifaces]) => {
                if (ifaces[callIface])
                    this._set(path, plain(ifaces[callIface].State));
            }),
            sub('org.freedesktop.DBus.ObjectManager', 'InterfacesRemoved', root, null, (_p, [path, ifaces]) => {
                if (ifaces.includes(callIface))
                    this._set(path, null);
            }),
            sub('org.freedesktop.DBus.Properties', 'PropertiesChanged', null, callIface, (path, [, changed]) => {
                if (changed.State !== undefined)
                    this._set(path, plain(changed.State));
            }),
        ];
        // ModemManager comes and goes (a restart, a modem that is not there yet): its calls are read again when it
        // is back, and none are left behind when it is gone
        this._ownerId = bus.signal_subscribe('org.freedesktop.DBus', 'org.freedesktop.DBus', 'NameOwnerChanged',
            '/org/freedesktop/DBus', name, Gio.DBusSignalFlags.NONE, (_c, _s, _p, _i, _m, params) => {
                const [, , owner] = params.deepUnpack();
                if (owner)
                    this._list();
                else
                    this._clear();
            });
        this.ready = this._list();
    }

    get active() {
        return this._active;
    }

    onChanged(callback) {
        this._handlers.add(callback);
        return () => this._handlers.delete(callback);
    }

    async _list() {
        let objects;
        try {
            [objects] = await call(this._bus, this._name, this._root, 'org.freedesktop.DBus.ObjectManager',
                'GetManagedObjects', null, '(a{oa{sa{sv}}})', Gio.DBusCallFlags.NO_AUTO_START);
        } catch {
            return;     // no such service: no calls
        }
        if (this._destroyed)
            return;
        for (const [path, ifaces] of Object.entries(objects)) {
            if (ifaces[this._iface])
                this._set(path, plain(ifaces[this._iface].State));
        }
    }

    _clear() {
        this._states.clear();
        this._update();
    }

    _set(path, state) {
        if (state === null)
            this._states.delete(path);
        else
            this._states.set(path, state);
        this._update();
    }

    _update() {
        const active = [...this._states.values()].some(s => this._counted.includes(s));
        if (active === this._active)
            return;
        this._active = active;
        for (const h of [...this._handlers])
            h();
    }

    destroy() {
        this._destroyed = true;
        for (const id of this._subs)
            this._bus.signal_unsubscribe(id);
        this._bus.signal_unsubscribe(this._ownerId);
        this._subs = [];
        this._handlers.clear();
    }
}

// iio-sensor-proxy's proximity sensor
export class ProximitySensor {
    constructor(bus = Gio.DBus.system, name = SENSOR) {
        this._bus = bus;
        this._name = name;
        this._proxy = null;
        this._claimed = false;
        this._readFar = false;      // since its service started
        this._changedId = 0;
        this._ownerId = 0;
        this._hasId = 0;
        this._handlers = new Set();
        this._ownerHandlers = new Set();
    }

    // 'ok', or why not: 'absent' (no iio-sensor-proxy), 'none' (it has no proximity sensor), 'denied' (the claim
    // was refused: polkit, or the sensor did not start)
    async claim() {
        if (!this._proxy) {
            try {
                this._proxy = await new Promise((resolve, reject) => Gio.DBusProxy.new(this._bus,
                    Gio.DBusProxyFlags.NONE, null, this._name, SENSOR_PATH, SENSOR, null, (_o, res) => {
                        try {
                            resolve(Gio.DBusProxy.new_finish(res));
                        } catch (e) {
                            reject(e);
                        }
                    }));
            } catch {
                return 'absent';
            }
        }
        const proxy = this._proxy;
        this._ownerId ||= proxy.connect('notify::g-name-owner', () => {
            const present = proxy.get_name_owner() !== null;
            this._readFar = false;
            if (!present)
                this._forget();
            for (const h of [...this._ownerHandlers])
                h(present);
        });
        // a service that has just started may find its sensor later than it takes its name
        this._hasId ||= proxy.connect('g-properties-changed', (_p, changed) => {
            if (changed.lookup_value('HasProximity', null)?.unpack() === true)
                for (const h of [...this._ownerHandlers])
                    h(true);
        });
        const owner = proxy.get_name_owner();
        if (!owner)
            return 'absent';
        if (proxy.get_cached_property('HasProximity')?.unpack() !== true)
            return 'none';
        try {
            await call(this._bus, this._name, SENSOR_PATH, SENSOR, 'ClaimProximity', null, null);
        } catch (e) {
            this._why = e.message ?? `${e}`;
            return proxy.get_name_owner() === owner ? 'denied' : 'absent';
        }
        if (proxy.get_name_owner() !== owner)
            return 'absent';        // gone right after it took the claim
        this._claimed = true;
        this._read();
        this._changedId = proxy.connect('g-properties-changed', (_p, changed) => {
            if (changed.lookup_value('ProximityNear', null) === null)
                return;
            this._read();
            for (const h of [...this._handlers])
                h();
        });
        return 'ok';
    }

    get why() {
        return this._why;
    }

    // iio-sensor-proxy answers a claim only after the sensor's first report, so what is read from then on is a reading
    _read() {
        if (this._proxy.get_cached_property('ProximityNear')?.unpack() === false)
            this._readFar = true;
    }

    // what the sensor says
    get saysNear() {
        return this._claimed && this._proxy?.get_cached_property('ProximityNear')?.unpack() === true;
    }

    // ... and what counts: near only from a sensor that has read far
    get near() {
        return this.saysNear && this._readFar;
    }

    onChanged(callback) {
        this._handlers.add(callback);
        return () => this._handlers.delete(callback);
    }

    // callback(present) when the service goes away, which ends a claim, or comes (back)
    onServiceChanged(callback) {
        this._ownerHandlers.add(callback);
        return () => this._ownerHandlers.delete(callback);
    }

    _forget() {
        if (!this._claimed)
            return false;
        this._claimed = false;
        this._proxy.disconnect(this._changedId);
        return true;
    }

    destroy() {
        this.release();
        this._handlers.clear();
        this._ownerHandlers.clear();
        for (const id of [this._ownerId, this._hasId].filter(i => i))
            this._proxy.disconnect(id);
        this._ownerId = 0;
        this._hasId = 0;
    }

    release() {
        if (!this._forget())
            return;
        call(this._bus, this._name, SENSOR_PATH, SENSOR, 'ReleaseProximity', null, null)
            .catch(e => console.error(`Atoll: proximity: not released: ${e.message ?? e}`));
    }
}

// The same names libcall-ui goes by (cui-audio-routing.c)
const isCallProfile = name => /Voice ?Call/.test(name ?? '');

// The speaker of a call: `loud` is true with it on. mixer is the shell's Gvc.MixerControl, or null; without a card in a
// call's profile callaudiod says it, and without callaudiod it is false.
export class Speaker {
    constructor(bus = Gio.DBus.session, name = CALLAUDIO, mixer = null) {
        this._handlers = new Set();
        this._proxy = null;
        this._destroyed = false;
        this._mixer = null;
        this._mixerIds = [];
        this._cards = new Map();        // card => handler id of its notify::profile
        if (mixer)
            this.watch(mixer);
        Gio.DBusProxy.new(bus, Gio.DBusProxyFlags.DO_NOT_AUTO_START, null, name, CALLAUDIO_PATH, CALLAUDIO, null,
            (_o, res) => {
                let proxy;
                try {
                    proxy = Gio.DBusProxy.new_finish(res);
                } catch {
                    return;
                }
                if (this._destroyed)
                    return;
                this._proxy = proxy;
                this._id = proxy.connect('g-properties-changed', () => this._changed());
                this._changed();
            });
    }

    // the mixer, when it comes after the start
    watch(mixer) {
        this._mixer = mixer;
        // the cards come, go (a sound server that restarts too) and are told of again when they change
        this._mixerIds = ['card-added', 'card-removed', 'state-changed'].map(signal => mixer.connect(signal, () => {
            this._watchCards();
            this._changed();
        }));
        this._watchCards();
        this._changed();
    }

    get loud() {
        const profiles = [...this._cards.keys()].map(card => card.profile).filter(isCallProfile);
        if (profiles.length)
            return profiles.some(p => p.includes('Speaker'));
        return this._proxy?.get_cached_property('SpeakerState')?.unpack() === SPEAKER_ON;
    }

    _changed() {
        for (const h of [...this._handlers])
            h();
    }

    _watchCards(cards = this._mixer?.get_cards() ?? []) {
        for (const [card, id] of [...this._cards]) {
            if (!cards.includes(card)) {
                card.disconnect(id);
                this._cards.delete(card);
            }
        }
        for (const card of cards) {
            if (!this._cards.has(card))
                this._cards.set(card, card.connect('notify::profile', () => this._changed()));
        }
    }

    onChanged(callback) {
        this._handlers.add(callback);
        return () => this._handlers.delete(callback);
    }

    destroy() {
        this._destroyed = true;
        this._handlers.clear();
        this._mixerIds.forEach(id => this._mixer.disconnect(id));
        this._mixerIds = [];
        this._watchCards([]);
        if (this._proxy && this._id)
            this._proxy.disconnect(this._id);
    }
}

// The panel, through mutter's DisplayConfig. restore() turns it on only when blank() turned it off and it is still off.
// The three calls only say what is wanted; one loop at a time brings the panel there and looks again after each answer
// of mutter's, so that the last call counts, however quickly they come.
export class Panel {
    constructor(bus = Gio.DBus.session) {
        this._bus = bus;
        this._ours = false;         // this part turned the panel off
        this._dark = false;         // wanted: off
        this._force = false;        // wanted: on, whoever turned it off
        this._asked = 0;            // counts the calls: a step whose answer comes after another call is taken again
        this._running = false;
    }

    _get() {
        return call(this._bus, DISPLAY, DISPLAY_PATH, 'org.freedesktop.DBus.Properties', 'Get',
            new GLib.Variant('(ss)', [DISPLAY, 'PowerSaveMode']), '(v)').then(([v]) => plain(v));
    }

    _set(mode) {
        return call(this._bus, DISPLAY, DISPLAY_PATH, 'org.freedesktop.DBus.Properties', 'Set',
            new GLib.Variant('(ssv)', [DISPLAY, 'PowerSaveMode', new GLib.Variant('i', mode)]), null);
    }

    blank() {
        this._want(true, false);
    }

    // The panel on, whoever turned it off: the owner pressed the power key
    turnOn() {
        this._want(false, true);
    }

    restore() {
        this._want(false, this._force);
    }

    // The panel as it is now, and no longer this part's
    leave() {
        this._ours = false;
        this._want(false, false);
    }

    get ours() {
        return this._ours;
    }

    async _want(dark, force) {
        this._dark = dark;
        this._force = force;
        this._asked++;
        if (this._running)
            return;
        this._running = true;
        for (let done = -1; done !== this._asked;) {
            const asked = this._asked;
            try {
                await this._step(asked);
            } catch (e) {
                console.error(`Atoll: proximity: the panel was not turned ${this._dark ? 'off' : 'on'}: ${e.message ?? e}`);
            }
            done = asked;
        }
        this._running = false;
    }

    async _step(asked) {
        if (!this._dark && !this._ours && !this._force)
            return;     // on is wanted, and this part did not turn it off
        const mode = await this._get();
        if (asked !== this._asked)
            return;     // something else is wanted by now
        if (this._dark) {
            if (mode !== POWER_ON)
                return;     // off already; whose it is stays as it was
            this._ours = true;      // also if the answer is an error: the panel may be off all the same
            await this._set(POWER_OFF);
            return;
        }
        if (mode === POWER_OFF || (this._force && mode !== POWER_ON))
            await this._set(POWER_ON);
        this._ours = false;
        if (asked === this._asked)
            this._force = false;
    }
}

export class Proximity {
    // calls   {active, onChanged(cb) => disconnect}
    // sensor  {claim() => 'ok'|why, release(), near, saysNear, onChanged(cb) => disconnect, onServiceChanged(cb) => disconnect}
    // speaker {loud, onChanged(cb) => disconnect} or null
    // screen  {blank(), restore(), wake(), leave()}: the panel off and the touch deaf, and back; wake() also turns on a
    //         panel that something else turned off; leave() only ends the deafness where the panel may stay off;
    //         onLit(callback) => disconnect: the panel was turned on
    // lock    {active, onChanged(cb) => disconnect}: whether the lock screen is up, locked or not yet; or null
    // isOff   () => the panel is off
    // later   (ms, callback) => cancel
    // log     (message) for the one line per reason
    constructor({calls, sensor, speaker = null, screen, lock = null, isOff = () => false, later = timeout, log = m => console.log(m)}) {
        this._calls = calls;
        this._sensor = sensor;
        this._speaker = speaker;
        this._screen = screen;
        this._lock = lock;
        this._isOff = isOff;
        this._later = later;
        this._log = log;
        this._awayHandlers = new Set();
        this._ringing = [];         // what watchRinging() was given
        this._rang = false;         // it is ringing that the claim is for
        this._cancelEnd = null;     // it stopped ringing, and the claim is kept for a moment
        this._beganOff = null;      // the screen was off as the ringing began, and nobody has unlocked since
        this._logged = new Set();
        this._claimed = false;
        this._pending = false;
        this._again = false;
        this._dark = false;
        this._woken = false;
        this._destroyed = false;
        this._unwatch = [calls.onChanged(() => this._sync()), sensor.onChanged(() => this._sensorChanged()),
            sensor.onServiceChanged(present => this._serviceChanged(present)),
            speaker?.onChanged(() => this._apply()),
            lock?.onChanged(() => this._lockChanged()),
            screen.onLit?.(() => {
                if (this._dark)
                    screen.blank();
            })].filter(Boolean);
        this._sync();
    }

    get claimed() {
        return this._claimed;
    }

    get dark() {
        return this._dark;
    }

    // callback() when the screen is no longer kept dark
    onAway(callback) {
        this._awayHandlers.add(callback);
        return () => this._awayHandlers.delete(callback);
    }

    get _wanted() {
        return this._calls.active || this._ringing.some(s => s.active);
    }

    // sources [{active, onChanged(callback) => disconnect}]: it rings while one of them is active. Returns the undo
    watchRinging(sources) {
        this._ringing = sources;
        const undo = sources.map(s => s.onChanged(() => this._sync()));
        this._sync();
        return () => {
            undo.forEach(u => u());
            this._ringing = [];
            this._sync();
        };
    }

    async _sync() {
        if (this._destroyed)
            return;
        if (!this._wanted) {
            if (!this._rang || !this._claimed)
                this._release();
            else
                this._cancelEnd ??= this._later(RING_END_MS, () => this._release());
            return;
        }
        this._cancelEnd?.();
        this._cancelEnd = null;
        this._rang = !this._calls.active;
        this._beganOff ??= this._isOff();
        if (this._claimed)
            this._apply();          // whether the speaker counts may have changed
        if (this._claimed || this._pending)
            return;
        this._pending = true;
        const result = await this._sensor.claim();
        this._pending = false;
        const again = this._again;
        this._again = false;
        if (result !== 'ok' && again) {
            this._sync();       // the service came back while the claim was on its way
            return;
        }
        if (result !== 'ok') {
            if (!this._logged.has(result)) {
                this._logged.add(result);
                this._log(`Atoll: proximity: no sensor for a call (${result}${this._sensor.why ? `: ${this._sensor.why}` : ''}); ` +
                    'the screen stays on');
            }
            return;
        }
        if (this._destroyed || !this._wanted) {
            // the call ended, or the part was given up, while the claim was on its way
            this._claimed = true;
            this._release();
            return;
        }
        this._claimed = true;
        this._log(`Atoll: proximity: claimed for ${this._rang ? 'ringing' : 'a call'}, sensor ${this._reading}`);
        this._apply();
    }

    // near, where that means something: at the ear, or in what may be a pocket
    get _near() {
        return this._sensor.near && (!this._rang || !!this._lock?.active || !!this._beganOff);
    }

    _lockChanged() {
        if (!this._lock.active)
            this._beganOff = false;
        this._apply();
    }

    // for the log
    get _reading() {
        if (this._near)
            return 'near';
        if (this._sensor.near)
            return 'near, which does not count unlocked while it rings';
        return this._sensor.saysNear ? 'near, which does not count before it has read far once' : 'far';
    }

    // The power key: true when the press turned the dark screen on (and is taken), false when the screen was not dark
    wake() {
        if (this._destroyed || !this._dark)
            return false;
        this._woken = true;
        this._log('Atoll: proximity: power key: screen on until the sensor reads far');
        this._apply();
        this._screen.wake?.();
        return true;
    }

    // The sensor's service: gone, the claim is lost, the screen comes back; there (again), claimed if a call is on
    _serviceChanged(present) {
        if (!present && this._claimed) {
            this._log('Atoll: proximity: the sensor service went away');
            this._release();
        } else if (present) {
            this._again = this._pending;
            this._sync();
        }
    }

    _sensorChanged() {
        if (!this._claimed)
            return;
        this._log(`Atoll: proximity: sensor ${this._reading}`);
        if (!this._sensor.near)
            this._woken = false;
        this._apply();
    }

    _apply() {
        // nothing changes in the moment after the ringing: answered, it is applied then
        if (this._destroyed || (this._cancelEnd && !this._woken))
            return;
        const loud = !this._rang && this._speaker?.loud;
        const dark = this._claimed && this._near && !loud && !this._woken;
        if (dark === this._dark)
            return;
        this._dark = dark;
        this._log(`Atoll: proximity: screen ${dark ? 'dark' : 'on'}`);
        if (dark) {
            this._screen.blank();
        } else {
            this._screen.restore();
            this._awayHandlers.forEach(h => h());
        }
    }

    _release() {
        const rang = this._cancelEnd !== null;
        this._cancelEnd?.();
        this._cancelEnd = null;
        this._rang = false;
        this._beganOff = null;
        this._woken = false;
        if (this._claimed) {
            this._claimed = false;
            this._sensor.release();
        }
        if (this._dark) {
            this._dark = false;
            if (rang)
                this._screen.leave();
            else
                this._screen.restore();
            this._awayHandlers.forEach(h => h());
        }
    }

    destroy() {
        this._destroyed = true;
        this._cancelEnd?.();
        this._cancelEnd = null;
        this._unwatch.forEach(u => u());
        this._unwatch = [];
        this._release();
    }
}
