// The phone stays awake while something plays, as Android's media wakelock does: Android keeps the CPU and the Wi-Fi
// up while media plays with the screen off (the media session holds a partial wakelock), and on Atoll the counterpart
// is a suspend inhibitor.
//
// Origin: VibeOS's extension/idleinhibit.js (https://github.com/pulpoff/vibeos), GPL-2.0-or-later, taken as Atoll's
// own part. VibeOS's debian/copyright gives its whole extension that licence (1f4fc9ff, 2026-12-10, where the rest
// of the tree moved to PolyForm Noncommercial 1.0.0), and Atoll's ADR 0012 point 3 records it. Changed from the
// original: the original counts the *idle* inhibitors, the ones that keep the screen on, and serves the shell's
// org.freedesktop.ScreenSaver in place of GNOME's proxy. What is asked for here is the other half: the *suspend*
// inhibitors, the ones that keep the phone out of suspend, and only while something plays. So the rule is written
// anew: the original's screen-timeout rule, its ScreenSaver service, its app's own rule (an inhibitor counts only
// while the app is in front) and its reading of each player's app are not carried over. What is taken from the
// original is the way it watches the MPRIS players: the bus's names for them, a proxy per player, and the player's
// PlaybackStatus.
//
// Who suspends an Atoll phone (journal of the 6T, 2026-12-11): gnome-settings-daemon alone. gsd-power after
// sleep-inactive-battery-timeout (300 s on battery), and gsd-media-keys at once when the power key is pressed
// (power-button-action 'suspend'). VibeOS's sleepd does not run on the 6T.
//
// Holding: a gnome-session inhibitor with the suspend flag, as a GtkApplication's gtk_application_inhibit() does and as
// stayawake.js's own toggle does. gsd-power then schedules no idle suspend, and gnome-session mirrors it to logind as a
// block-weak sleep inhibitor. gnome-session drops it when the shell's bus name goes, so a crashed shell keeps nothing.
//
// The power key is the other half: gsd-media-keys suspends with SD_LOGIND_SKIP_INHIBITORS and asks no session
// inhibitor, so no inhibitor would keep the phone up on a press of the power key. While something plays, the shell
// takes the key (as stayawake.js's toggle does) and locks the screen instead: a press is a request to put the phone
// away, and with music in the pocket that must not end the music. The lock screen's own power key (powerkey.js) is
// asked first, so a press on a dark screen still wakes it.
//
// What plays: an MPRIS player whose PlaybackStatus is "Playing" (org.mpris.MediaPlayer2.Player). The players are the
// bus's own: their names on it, a proxy per player, and the proxy's g-properties-changed. A player that does not
// implement MPRIS is not seen: PipeWire's streams are not read, so the audio of a player without MPRIS (a browser's,
// say) does not hold the phone awake. Not covered.
//
// The hold is given back as soon as nothing plays any more: the last player paused or stopped, or it left the bus.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const SUSPEND = 4;               // GsmInhibitorFlag: GSM_INHIBITOR_FLAG_SUSPEND
export const APP_ID = 'shell@atoll';
export const REASON = 'Media is playing';
// the MPRIS bus name of a player: org.mpris.MediaPlayer2.<something>
export const MPRIS_PREFIX = 'org.mpris.MediaPlayer2.';

const SM = ['org.gnome.SessionManager', '/org/gnome/SessionManager', 'org.gnome.SessionManager'];
const MPRIS_PATH = '/org/mpris/MediaPlayer2';
const MPRIS_PLAYER = 'org.mpris.MediaPlayer2.Player';

function call(bus, [name, path, iface], method, args, type) {
    return new Promise((resolve, reject) => bus.call(name, path, iface, method, args,
        type ? new GLib.VariantType(type) : null, Gio.DBusCallFlags.NONE, -1, null, (b, res) => {
            try {
                resolve(b.call_finish(res).deepUnpack());
            } catch (e) {
                reject(e);
            }
        }));
}

// gnome-session on the session bus
export const sessionManager = {
    async inhibit(reason, appId = APP_ID) {
        const [cookie] = await call(Gio.DBus.session, SM, 'Inhibit',
            new GLib.Variant('(susu)', [appId, 0, reason, SUSPEND]), '(u)');
        return cookie;
    },
    async uninhibit(cookie) {
        await call(Gio.DBus.session, SM, 'Uninhibit', new GLib.Variant('(u)', [cookie]), null);
    },
};

// Whether a player says it plays: its PlaybackStatus is "Playing". A player without the property (one that does not
// implement it, or a stand-in that has none) plays not.
export function isPlaying(player) {
    return player?.status === 'Playing';
}

// The players that play now, out of a list of players: those whose PlaybackStatus is "Playing"
export function playing(players) {
    return [...players].filter(isPlaying);
}

// The MPRIS players on the bus: their names, a proxy for each, and the proxy's g-properties-changed.
//
// The source is given to the part (as the shell's other parts take what they need), so that the part can be checked
// where the shell is not at hand (the package's test). The source's shape is the shell's MprisSource's: a list of
// players, each with a status and a 'changed' of its own, and the signals 'player-added' and 'player-removed'.
export class MprisSource {
    constructor(bus = Gio.DBus.session) {
        this._bus = bus;
        this.players = [];
        this._handlers = new Map();
        this._next = 1;
        this._proxies = new Map();     // a bus name: {proxy, changedId}
        this._seen = new Set();        // the bus names that were looked at, so that a player is looked at once
        this._destroyed = false;       // the source is given up: a player that comes late is not looked at
        // the bus's names: a player comes (an owner) and goes (no owner). The sender is left open: the bus daemon
        // signals with its own unique name, not with org.freedesktop.DBus.
        this._ownerId = bus.signal_subscribe(null, 'org.freedesktop.DBus', 'NameOwnerChanged',
            '/org/freedesktop/DBus', MPRIS_PREFIX.slice(0, -1), Gio.DBusSignalFlags.MATCH_ARG0_NAMESPACE,
            (_c, _s, _p, _i, _sig, params) => {
                const [name, , owner] = params.deepUnpack();
                if (owner)
                    this._add(name);
                else
                    this._remove(name);
            });
        this._list();
    }

    connectObject(signal, handler, owner) {
        const id = this._next++;
        this._handlers.set(id, {signal, handler, owner});
        return id;
    }

    disconnectObject(owner) {
        this._handlers = new Map([...this._handlers].filter(([, h]) => h.owner !== owner));
    }

    _emit(signal, ...args) {
        for (const h of [...this._handlers.values()])
            if (h.signal === signal)
                h.handler(this, ...args);
    }

    // the players that are on the bus already
    async _list() {
        let names = [];
        try {
            [names] = await call(this._bus, ['org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus'],
                'ListNames', null, '(as)');
        } catch (e) {
            console.error(`Atoll: media wakelock: the bus's names: ${e.message ?? e}`);
            return;
        }
        for (const name of names.filter(n => n.startsWith(MPRIS_PREFIX)))
            this._add(name);
    }

    // a player on the bus: a proxy for it, and its PlaybackStatus
    async _add(name) {
        if (this._destroyed || this._seen.has(name))
            return;
        this._seen.add(name);
        let proxy;
        try {
            proxy = await new Promise((resolve, reject) => Gio.DBusProxy.new(this._bus,
                Gio.DBusProxyFlags.DO_NOT_AUTO_START, null, name, MPRIS_PATH, MPRIS_PLAYER, null, (o, res) => {
                    try {
                        resolve(Gio.DBusProxy.new_finish(res));
                    } catch (e) {
                        reject(e);
                    }
                }));
        } catch (e) {
            // a player that is gone already, or one that does not implement the interface
            this._seen.delete(name);
            return;
        }
        if (this._destroyed || !this._seen.has(name)) {
            // the source is given up, or the player left the bus, while the proxy was made
            return;
        }
        const player = {name, status: 'Stopped', _handlers: new Map(), _next: 1};
        player.connectObject = (signal, handler, owner) => {
            const id = player._next++;
            player._handlers.set(id, {signal, handler, owner});
            return id;
        };
        player.disconnectObject = owner => {
            player._handlers = new Map([...player._handlers].filter(([, h]) => h.owner !== owner));
        };
        const changedId = proxy.connect('g-properties-changed', () => {
            player.status = proxy.get_cached_property('PlaybackStatus')?.unpack() ?? 'Stopped';
            for (const h of [...player._handlers.values()])
                if (h.signal === 'changed')
                    h.handler(player);
        });
        this._proxies.set(name, {proxy, changedId});
        this.players.push(player);
        player.status = proxy.get_cached_property('PlaybackStatus')?.unpack() ?? 'Stopped';
        this._emit('player-added', player);
    }

    // a player left the bus: it plays no more
    _remove(name) {
        this._seen.delete(name);
        const i = this.players.findIndex(p => p.name === name);
        if (i < 0)
            return;
        const [player] = this.players.splice(i, 1);
        const p = this._proxies.get(name);
        if (p) {
            p.proxy.disconnect(p.changedId);
            this._proxies.delete(name);
        }
        this._emit('player-removed', player);
    }

    destroy() {
        this._destroyed = true;
        this._bus.signal_unsubscribe(this._ownerId);
        for (const name of [...this._proxies.keys()])
            this._remove(name);
        this._handlers.clear();
    }
}

export class IdleInhibit {
    // @players: the MPRIS players, as the shell's MprisSource: {players, connectObject(signal, handler, owner)};
    //           each player's own 'changed' is connected too, and its status is read from it;
    //        @session: gnome-session's shape ({inhibit(reason), uninhibit(cookie)});
    //        @hookPowerKey: (handler) => restore or null: handler() is called on each power key press and returns
    //                true when it took the press (gsd-media-keys then does not hear of it);
    //        @isLocked: () => the lock screen is up;
    //        @lock: () => locks the screen (and the screen saver going active blanks it)
    //        @blank: () => turns the panel off; a press on the lit lock screen does that
    constructor({players, session = sessionManager, hookPowerKey = null, isLocked = () => false, lock = () => {},
        blank = () => {}} = {}) {
        this._source = players;
        this._session = session;
        this._isLocked = isLocked;
        this._lock = lock;
        this._blank = blank;
        this._cookie = null;            // this part's inhibitor
        this._pending = false;          // an inhibit is on its way
        this._destroyed = false;
        this._watched = new Set();
        this._restorePowerKey = hookPowerKey ? hookPowerKey(() => this._powerKey()) : null;
        this._connect();
    }

    // Whether the phone is held awake by this part
    get held() {
        return this._cookie !== null;
    }

    // The players this part watches
    get players() {
        const all = new Set(this._watched);
        for (const player of this._source?.players ?? [])
            all.add(player);
        return all;
    }

    // Whether something plays now
    get playing() {
        return playing(this.players).length > 0;
    }

    // the source's own signals, and the players' own 'changed'
    _connect() {
        const source = this._source;
        if (!source)
            return;
        source.connectObject?.('player-added', (_s, player) => this._watch(player), this);
        source.connectObject?.('player-removed', (_s, player) => this._unwatch(player), this);
        for (const player of source.players ?? [])
            this._watch(player);
    }

    _watch(player) {
        if (this._watched.has(player))
            return;
        this._watched.add(player);
        player.connectObject?.('changed', () => this._sync(), this);
        this._sync();
    }

    _unwatch(player) {
        if (!this._watched.delete(player))
            return;
        player.disconnectObject?.(this);
        this._sync();
    }

    // The hold follows what plays: taken while something plays, given back when nothing does
    _sync() {
        if (this._destroyed)
            return;
        const should = this.playing;
        if (should === this.held)
            return;
        if (should)
            this._take();
        else
            this._release();
    }

    // The inhibitor taken. It answers a moment later: the hold is wanted when the answer comes, and given back when
    // nothing plays any more by then (a player that paused in between).
    async _take() {
        if (this._destroyed || this._pending || this._cookie !== null)
            return;
        this._pending = true;
        let cookie;
        try {
            cookie = await this._session.inhibit(REASON);
        } catch (e) {
            this._pending = false;
            console.error(`Atoll: media wakelock: not held: ${e.message ?? e}`);
            return;
        }
        this._pending = false;
        if (this._destroyed || !this.playing) {
            // nothing plays any more, or the part is given up: the hold is given back at once
            this._session.uninhibit(cookie).catch(e =>
                console.error(`Atoll: media wakelock: not released: ${e.message ?? e}`));
            return;
        }
        this._cookie = cookie;
    }

    _release() {
        if (this._cookie === null)
            return;
        const cookie = this._cookie;
        this._cookie = null;
        this._session.uninhibit(cookie).catch(e =>
            console.error(`Atoll: media wakelock: not released: ${e.message ?? e}`));
    }

    // true: the press is this part's (the phone stays awake and locks instead); false: gsd-media-keys suspends as before
    _powerKey() {
        if (!this.playing)
            return false;
        if (this._isLocked())
            this._blank();
        else
            this._lock();
        return true;
    }

    destroy() {
        this._destroyed = true;
        this._restorePowerKey?.();
        this._restorePowerKey = null;
        for (const player of this._watched)
            player.disconnectObject?.(this);
        this._watched.clear();
        this._source?.disconnectObject?.(this);
        this._release();
    }
}
