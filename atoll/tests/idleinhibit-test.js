// idleinhibit.sh's test: shell-atoll/idleinhibit.js, the phone's media wakelock.
//
// The MPRIS players are real: a player of the test's own on a session bus of the test's own (dbus-run-session), with
// the org.mpris.MediaPlayer2.Player's PlaybackStatus as a property that the test sets. The source is the part's own
// (shell-atoll/idleinhibit.js's MprisSource), which reads the bus the way GNOME Shell's does: the players' names on
// it, a proxy per player, the player's PlaybackStatus. gnome-session is stood in for by one on the same bus: its
// Inhibit and Uninhibit are counted, and the app id, the reason and the flags of the inhibitor are kept, so that the
// part's own inhibitor can be told from another's.
//
//   A  nothing plays: no inhibitor, and the power key is not taken
//   B  a player that plays: an inhibitor with the suspend flag under shell@atoll
//   C  the player pauses: the inhibitor is given back
//   D  the player plays again: the inhibitor is taken again
//   E  isPlaying and playing; two players, one of them playing: held while the other still plays
//   F  the player leaves the bus: the inhibitor is given back
//   G  the power key while something plays: the shell's; it locks the screen, on the lock screen it turns it off
//   H  the power key with nothing playing: gsd-media-keys' (the part does not take it)
//   I  gnome-session refuses the inhibitor: nothing is held, and the power key is still the shell's
//   J  destroy() gives the inhibitor back and lets the power key go
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import System from 'system';

import {APP_ID, IdleInhibit, MprisSource, REASON, SUSPEND, isPlaying, playing} from '../shell-atoll/idleinhibit.js';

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
    const end = GLib.get_monotonic_time() + ms * 1000;
    for (;;) {
        if (cond())
            return true;
        if (GLib.get_monotonic_time() > end)
            return cond();
        await new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 20, () => {
            resolve();
            return GLib.SOURCE_REMOVE;
        }));
    }
}

// ---- the bus: a stand-in gnome-session and a stand-in MPRIS player ----------------------------------------------------
const SM_XML = `<node><interface name="org.gnome.SessionManager">
  <method name="Inhibit"><arg type="s" direction="in"/><arg type="u" direction="in"/><arg type="s" direction="in"/>
    <arg type="u" direction="in"/><arg type="u" direction="out"/></method>
  <method name="Uninhibit"><arg type="u" direction="in"/></method>
</interface></node>`;

const session = {next: 0, inhibitors: new Map()};
const smObject = Gio.DBusExportedObject.wrapJSObject(SM_XML, {
    InhibitAsync([app, , reason, flags], invocation) {
        const cookie = ++session.next;
        session.inhibitors.set(cookie, {app, reason, flags});
        invocation.return_value(new GLib.Variant('(u)', [cookie]));
    },
    UninhibitAsync([cookie], invocation) {
        session.inhibitors.delete(cookie);
        invocation.return_value(null);
    },
});
smObject.export(Gio.DBus.session, '/org/gnome/SessionManager');

const ROOT_XML = `<node><interface name="org.mpris.MediaPlayer2">
  <property name="DesktopEntry" type="s" access="read"/></interface></node>`;
const PLAYER_XML = `<node><interface name="org.mpris.MediaPlayer2.Player">
  <property name="PlaybackStatus" type="s" access="read"/></interface></node>`;

// an MPRIS player on the bus, whose PlaybackStatus the test sets. Each player has a connection of its own: MPRIS's
// path is the same for every player (/org/mpris/MediaPlayer2), so two players cannot be exported on one connection.
class FakePlayer {
    constructor(name, entry, {ownConnection = false} = {}) {
        this.name = name;
        this.entry = entry;
        this.status = 'Stopped';
        this.bus = ownConnection ? Gio.DBusConnection.new_for_address_sync(
            GLib.getenv('DBUS_SESSION_BUS_ADDRESS'), Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT |
            Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, null, null) : Gio.bus_get_sync(Gio.BusType.SESSION, null);
        // the getters read the player's own state: a getter of an object literal has no "this" of its own
        const state = this;
        this.root = Gio.DBusExportedObject.wrapJSObject(ROOT_XML, {
            get DesktopEntry() {
                return state.entry;
            },
        });
        this.root.export(this.bus, '/org/mpris/MediaPlayer2');
        this.player = Gio.DBusExportedObject.wrapJSObject(PLAYER_XML, {
            get PlaybackStatus() {
                return state.status;
            },
        });
        this.player.export(this.bus, '/org/mpris/MediaPlayer2');
    }

    async own() {
        await new Promise(resolve => {
            this.owner = Gio.bus_own_name_on_connection(this.bus, this.name,
                Gio.BusNameOwnerFlags.NONE, () => resolve(), null);
        });
    }

    setStatus(status) {
        this.status = status;
        this.player.emit_property_changed('PlaybackStatus', new GLib.Variant('s', status));
        this.player.flush();
    }

    close() {
        if (this.owner)
            Gio.bus_unown_name(this.owner);
        this.root.unexport();
        this.player.unexport();
    }
}

// ---- the part, with the stand-ins -----------------------------------------------------------------------------------
function rig({refuse = false, hookable = true} = {}) {
    const t = {locks: 0, blanks: 0, locked: false, power: null, restored: false};
    const source = new MprisSource();
    const part = new IdleInhibit({
        players: source,
        session: {
            inhibit: async reason => {
                if (refuse)
                    throw new Error('refused');
                const cookie = ++session.next;
                session.inhibitors.set(cookie, {app: APP_ID, reason, flags: SUSPEND});
                return cookie;
            },
            uninhibit: async cookie => {
                session.inhibitors.delete(cookie);
            },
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
    });
    t.part = part;
    t.source = source;
    // the part's own inhibitor: the one under shell@atoll with the suspend flag
    t.held = () => [...session.inhibitors.values()].filter(i => i.app === APP_ID && i.flags === SUSPEND);
    return t;
}

// a player on the bus, playing or not
async function player(name, entry, status, options = {}) {
    const p = new FakePlayer(name, entry, options);
    await p.own();
    if (status)
        p.setStatus(status);
    return p;
}

// ---- A ----
{
    const t = rig();
    await flush();
    check('A nothing plays: no inhibitor', t.held().length === 0, JSON.stringify([...session.inhibitors]));
    check('A nothing plays: the power key is not taken', t.power() === false && t.locks === 0);
    t.part.destroy();
    t.source.destroy();
}

// ---- B, C, D ----
{
    const t = rig();
    await flush();
    const p = await player('org.mpris.MediaPlayer2.testplayer', 'test.player', 'Playing');
    await until(() => t.source.players.length === 1);
    await until(() => t.held().length === 1);
    const held = t.held()[0];
    check('B a player that plays: an inhibitor with the suspend flag', held?.flags === SUSPEND &&
        held?.reason === REASON && held?.app === APP_ID, JSON.stringify(held));

    p.setStatus('Paused');
    await until(() => t.held().length === 0);
    check('C the player pauses: the inhibitor is given back', t.held().length === 0,
        JSON.stringify([...session.inhibitors]));

    p.setStatus('Playing');
    await until(() => t.held().length === 1);
    check('D the player plays again: the inhibitor is taken again', t.held().length === 1,
        JSON.stringify([...session.inhibitors]));
    p.close();
    await until(() => t.source.players.length === 0);
    t.part.destroy();
    t.source.destroy();
}

// ---- E ----
{
    check('E isPlaying', isPlaying({status: 'Playing'}) === true && isPlaying({status: 'Paused'}) === false &&
        isPlaying({}) === false && isPlaying(null) === false);
    check('E playing', playing([{status: 'Playing'}, {status: 'Paused'}, {status: 'Playing'}]).length === 2);

    const t = rig();
    await flush();
    const one = await player('org.mpris.MediaPlayer2.one', 'one.player', 'Playing');
    await until(() => t.source.players.length === 1);
    const two = await player('org.mpris.MediaPlayer2.two', 'two.player', 'Stopped', {ownConnection: true});
    await until(() => t.source.players.length === 2);
    await until(() => t.held().length === 1);
    check('E two players, one playing: held', t.held().length === 1);
    two.setStatus('Playing');
    await until(() => t.source.players.every(p => p.status === 'Playing'));
    one.setStatus('Paused');
    await until(() => t.held().length === 1);
    check('E the other still plays: still held', t.held().length === 1);
    two.setStatus('Paused');
    await until(() => t.held().length === 0);
    check('E none plays any more: given back', t.held().length === 0);
    one.close();
    two.close();
    t.part.destroy();
    t.source.destroy();
}

// ---- F ----
{
    const t = rig();
    await flush();
    const p = await player('org.mpris.MediaPlayer2.leaving', 'leaving.player', 'Playing');
    await until(() => t.source.players.length === 1);
    await until(() => t.held().length === 1);
    check('F playing: held', t.held().length === 1);
    p.close();
    await until(() => t.source.players.length === 0);
    await until(() => t.held().length === 0);
    check('F the player leaves the bus: the inhibitor is given back', t.held().length === 0,
        JSON.stringify([...session.inhibitors]));
    t.part.destroy();
    t.source.destroy();
}

// ---- G, H ----
{
    const t = rig();
    await flush();
    const p = await player('org.mpris.MediaPlayer2.keyplayer', 'key.player', 'Playing');
    await until(() => t.source.players.length === 1);
    await until(() => t.held().length === 1);
    check('G something plays: the press is the shell\'s and locks', t.power() === true && t.locks === 1, `${t.locks}`);
    t.locked = true;
    check('G on the lock screen: taken, no second lock, the panel off', t.power() === true && t.locks === 1 &&
        t.blanks === 1, `${t.locks} ${t.blanks}`);
    p.close();
    await until(() => t.source.players.length === 0);
    check('H nothing plays: the power key is gsd-media-keys\'', t.power() === false && t.locks === 1, `${t.locks}`);
    t.part.destroy();
    t.source.destroy();
}

// ---- I ----
{
    const t = rig({refuse: true});
    await flush();
    const p = await player('org.mpris.MediaPlayer2.refused', 'refused.player', 'Playing');
    await until(() => t.source.players.length === 1);
    await flush();
    await flush();
    check('I a refused inhibitor: nothing is held', t.held().length === 0, JSON.stringify([...session.inhibitors]));
    check('I the power key is still the shell\'s', t.power() === true && t.locks === 1, `${t.locks}`);
    p.close();
    t.part.destroy();
    t.source.destroy();
}

// ---- J ----
{
    const t = rig();
    await flush();
    const p = await player('org.mpris.MediaPlayer2.destroyed', 'destroyed.player', 'Playing');
    await until(() => t.source.players.length === 1);
    await until(() => t.held().length === 1);
    t.part.destroy();
    await flush();
    check('J destroy() gives the inhibitor back', t.held().length === 0, JSON.stringify([...session.inhibitors]));
    check('J destroy() lets the power key go', t.restored === true);
    p.close();
    t.source.destroy();
}

console.log(failures ? `FAILED ${failures}` : 'ALL PASSED');
System.exit(failures ? 1 : 0);
