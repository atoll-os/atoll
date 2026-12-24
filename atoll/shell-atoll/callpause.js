// What plays is paused for a phone call and plays on after it, as on Android and iOS. A podcast on Bluetooth headphones
// went on through a whole call that was at the earpiece (owner's phone, 2026-12-24).
//
// The call: ModemManager's (proximity.js's ModemCalls), and GNOME Calls' own objects on the session bus, which also
// have a call without a modem (SIP). From the first ring or the dialing on, not only at the ear, until the last call is
// over: answered, declined and missed ones are the same here.
//
// The players: every MPRIS player that plays as the call comes gets Pause. What the person starts during the call is
// theirs and stays on, also when a second call comes. After the last call exactly those play on that were paused here,
// are still "Paused", and were not touched in between: a player that was seen to play, to stop or to go is let go of.
//
// - After the call it takes RESUME_DELAY_MS: the sound card leaves the call's profile first, and a call that follows
//   at once finds the media still paused.
// - What played on headphones does not play on over the loudspeaker: when it was paused on an output of the person's own
//   (Bluetooth, USB, a jack) and none is in use after the delay, OUTPUT_WAIT_MS more are left for one to come back (the
//   built-in card's outputs go and come with its call profile), and then the player is let go of, paused. What played
//   over the loudspeaker plays on wherever sound plays then. Without a mixer that tells, it plays on.
// - There is no longest call after which nothing plays on: its length says nothing about whether the person wants
//   the podcast back, and one press on pause ends it either way. A player nobody wants any more is one they closed.
// - A player may take a while to pause, and still says "Playing" meanwhile. For ANSWER_MS that is no sign of the
//   person; after it the player is not ours. It is the same with Play after the call.
// - The phone is held awake as long as something waits here: gsd-power's idle time runs through the call, and the
//   phone would sleep before the podcast plays on.
//
// Nothing is stored: a shell that starts anew during a call, or this part, forgets what it paused, and nothing plays on
// by itself. A call that is there already as this part starts pauses nothing either: what plays then may have been
// started by the person during the call.
//
// Not covered: a player with CanPause false, and sound without MPRIS (atoll-os/atoll#306).
import Gio from 'gi://Gio';

import {ANY_CALL, MM, ModemCalls} from './proximity.js';
import {clock} from './stayawake.js';

export const RESUME_DELAY_MS = 1500;
export const ANSWER_MS = 5000;
export const OUTPUT_WAIT_MS = 5000;

export const CALLS = 'org.gnome.Calls';
export const CALLS_PATH = '/org/gnome/Calls';
export const CALLS_CALL = 'org.gnome.Calls.Call';
// its State: active, held, dialing, alerting, incoming, waiting; not unknown (0) and disconnected (7)
export const CALLS_STATES = [1, 2, 3, 4, 5, 6];

export const ringingCalls = (bus = Gio.DBus.system) => new ModemCalls(bus, MM, {states: ANY_CALL});
export const appCalls = (bus = Gio.DBus.session) =>
    new ModemCalls(bus, CALLS, {states: CALLS_STATES, path: CALLS_PATH, iface: CALLS_CALL});

export class CallPause {
    // calls    [{active, ready, onChanged(callback) => disconnect}]
    // players  {names, get(name, property), send(name, method) => promise, onChanged(callback(name)) => disconnect},
    //          stayawake.js's MediaPlayers
    // output   {now: 'outside', 'inside', 'unknown' or null (no mixer), onChanged(callback) => disconnect}, outputs.js's
    //          OutputPlace
    // hold     (on) => keeps the phone awake
    // clock    {later(ms, callback) => cancel}
    constructor({calls, players, output = {now: null, onChanged: () => () => {}}, hold = () => {}, clock: time = clock}) {
        this._calls = calls;
        this._players = players;
        this._output = output;
        this._hold = hold;
        this._clock = time;
        this._held = new Map();         // a player's name: {asked: 'Pause', 'Play' or null (it is paused), outside, cancel}
        this._on = false;
        this._resuming = null;          // cancels the delay after the call
        this._waiting = null;           // cancels the wait for an output after it
        this._place = output.now;       // where media played last
        this._destroyed = false;
        this._unwatch = [players.onChanged(name => this._changed(name)), output.onChanged(() => this._outputChanged())];
        for (const c of calls) {
            c.ready.then(() => {
                if (this._destroyed)
                    return;
                this._unwatch.push(c.onChanged(() => this._sync()));
                this._on ||= c.active;  // a call from before: nothing is paused for it
            });
        }
    }

    _sync() {
        const on = this._calls.some(c => c.active);
        if (on === this._on)
            return;
        this._on = on;
        this._cancelResume();
        if (on) {
            this._pause();
            return;
        }
        this._resuming = this._clock.later(RESUME_DELAY_MS, () => {
            this._resuming = null;
            this._waiting = this._clock.later(OUTPUT_WAIT_MS, () => {
                this._waiting = null;
                this._playAllOn();
            });
            this._playAllOn();
        });
    }

    _cancelResume() {
        this._resuming?.();
        this._waiting?.();
        this._resuming = this._waiting = null;
    }

    // The card may have a call's outputs before the call is seen here: 'unknown' keeps the last one
    _outputChanged() {
        const {now} = this._output;
        if (now !== 'unknown')
            this._place = now;
        this._playAllOn();
    }

    _playAllOn() {
        [...this._held.keys()].forEach(name => this._playOn(name));
    }

    _pause() {
        const {names} = this._players;
        // also one asked to play on after the last call that does not say "Playing" yet
        const playing = names.filter(n => this._held.get(n)?.asked === 'Play' ||
            this._players.get(n, 'PlaybackStatus') === 'Playing' && this._players.get(n, 'CanPause') !== false);
        playing.forEach(n => this._ask(n, 'Pause'));
        if (playing.length)
            console.log(`Atoll: a call: paused ${playing.join(', ')}`);
    }

    // the call is over and the delay too; one that has not paused yet follows when it has
    _playOn(name) {
        const player = this._held.get(name);
        if (this._on || this._resuming || player?.asked !== null)
            return;
        const {now} = this._output;
        if (player.outside && now !== 'outside') {
            if (this._waiting)
                return;
            if (now !== null) {
                console.log(`Atoll: the call is over: ${name} stays paused, its headphones are gone`);
                this._letGo(name);
                return;
            }
        }
        console.log(`Atoll: the call is over: ${name} plays on`);
        this._ask(name, 'Play');
    }

    _ask(name, method) {
        const before = this._held.get(name);
        before?.cancel?.();
        const player = {asked: method, outside: before?.outside ?? this._place === 'outside', cancel: null};
        player.cancel = this._clock.later(ANSWER_MS, () => {
            player.cancel = null;
            this._answered(name, player);
        });
        this._held.set(name, player);
        this._hold(true);
        this._players.send(name, method).catch(e => {
            if (this._held.get(name) !== player)
                return;
            console.error(`Atoll: ${name} did not take ${method}: ${e.message ?? e}`);
            this._letGo(name);
        });
    }

    // Its status after ANSWER_MS, or as soon as it is the one asked for
    _answered(name, player) {
        player.cancel?.();
        player.cancel = null;
        if (player.asked === 'Pause' && this._players.get(name, 'PlaybackStatus') === 'Paused') {
            player.asked = null;
            this._playOn(name);
        } else {
            this._letGo(name);
        }
    }

    _changed(name) {
        const player = this._held.get(name);
        if (!player)
            return;
        const status = this._players.get(name, 'PlaybackStatus');
        if (player.asked === 'Pause' && status === 'Playing' || player.asked !== 'Pause' && status === 'Paused')
            return;                     // not yet, or something else of it changed
        this._answered(name, player);
    }

    _letGo(name) {
        this._held.get(name)?.cancel?.();
        this._held.delete(name);
        if (!this._held.size)
            this._hold(false);
    }

    destroy() {
        this._destroyed = true;
        this._unwatch.splice(0).forEach(unwatch => unwatch());
        this._cancelResume();
        [...this._held.keys()].forEach(name => this._letGo(name));
    }
}
