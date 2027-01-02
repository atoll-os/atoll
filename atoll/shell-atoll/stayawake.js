// The reasons to keep the phone awake: the Stay Awake tile, media that plays, a hotspot that is on, a charger or a USB
// cable with Automatic Suspend off for it. This part holds one inhibitor and one hook on the power key for all of them;
// the tile and the top bar's icon are stayawaketoggle.js.
//
// Who suspends an Atoll phone (journal of the 6T, 2026-12-11): gnome-settings-daemon alone. gsd-power after
// sleep-inactive-battery-timeout (300 s on battery), and gsd-media-keys at once when the power key is pressed
// (power-button-action 'suspend'). VibeOS's sleepd does not run on the 6T.
//
// Holding: a gnome-session inhibitor with the suspend flag, as a GtkApplication's gtk_application_inhibit() takes.
// gsd-power then schedules no idle suspend (an inhibitor at logind alone would not tell it), and gnome-session mirrors it
// to logind as a block-weak sleep inhibitor. gnome-session drops it when the shell's bus name goes, so a crashed shell
// keeps nothing. The power key is the other half: gsd-media-keys suspends with SD_LOGIND_SKIP_INHIBITORS and asks no
// session inhibitor, so while the phone is held awake the shell takes the key itself and locks (the screen saver going
// active has gsd-power blank the panel at once). On the lit lock screen a press turns the panel off.
//
// A reason may linger: gsd-power's idle time counts from the last input, not from the end of the hold, so a podcast
// paused on the headset after ten minutes in the pocket had the phone suspend at once, and the headset could not play on.
//
// Others hold the phone awake too: an app by a gnome-session inhibitor with the suspend flag (an idle-only one, such as
// a video's, keeps the screen on, not the phone out of suspend), a service by a logind "block" inhibitor on sleep (an
// install, an update). gnome-session's own block-weak mirror and the delay inhibitors (NetworkManager, ModemManager,
// gsd-power) do not count. The power key is taken for them as well; both services say when their inhibitors change
// (logind: PropertiesChanged with BlockInhibited, seen with systemd 262). The tile is on only for its own reason; what
// others hold is its subtitle, and the top bar's icon shows either.
//
// The tile's own hold is not kept across sessions: a new session starts with it off, as a forgotten one costs a night's
// battery. The charger's is GNOME's setting, which stays: it ends with the cable.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const SUSPEND = 4;               // GsmInhibitorFlag: GSM_INHIBITOR_FLAG_SUSPEND
export const APP_ID = 'shell@atoll';
export const REASON = 'Stay Awake, media, a hotspot or a charger';
// the power key's xkb keycode on Wayland: the evdev KEY_POWER (116) + 8
export const POWER_KEYCODE = 124;
// After a pause: long enough for a ticket inspector or a few words, and short of gsd-power's 300 s, so that a pause made
// on the screen delays no idle suspend. Gaps between two tracks are in it
export const PAUSE_LINGER_MS = 180 * 1000;
// After the player is gone: it may be starting again, but nobody can press play on it
export const GONE_LINGER_MS = 30 * 1000;
// A player that says it plays while no sound runs: long enough for a stream to load again after a hole in the network
export const SILENT_MS = 180 * 1000;
export const SILENT_CHECK_MS = 30 * 1000;

const SM = ['org.gnome.SessionManager', '/org/gnome/SessionManager', 'org.gnome.SessionManager'];
const LOGIND = ['org.freedesktop.login1', '/org/freedesktop/login1', 'org.freedesktop.login1.Manager'];
const DBUS = ['org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus'];
const MPRIS = 'org.mpris.MediaPlayer2';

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
    async inhibit() {
        const [cookie] = await call(Gio.DBus.session, SM, 'Inhibit',
            new GLib.Variant('(susu)', [APP_ID, 0, REASON, SUSPEND]), '(u)');
        return cookie;
    },
    async uninhibit(cookie) {
        await call(Gio.DBus.session, SM, 'Uninhibit', new GLib.Variant('(u)', [cookie]), null);
    },
    // [{appId, flags}]; an inhibitor gone between the list and its read is left out
    async inhibitors() {
        const [paths] = await call(Gio.DBus.session, SM, 'GetInhibitors', null, '(ao)');
        const one = async path => {
            const at = [SM[0], path, 'org.gnome.SessionManager.Inhibitor'];
            const [[appId], [flags]] = await Promise.all(['GetAppId', 'GetFlags']
                .map(m => call(Gio.DBus.session, at, m, null, null)));
            return {appId, flags};
        };
        return (await Promise.allSettled(paths.map(one))).filter(r => r.status === 'fulfilled').map(r => r.value);
    },
    // callback() whenever an inhibitor comes or goes; returns the disconnect
    watch(callback) {
        const id = Gio.DBus.session.signal_subscribe(SM[0], SM[2], null, SM[1], null, Gio.DBusSignalFlags.NONE,
            (_bus, _sender, _path, _iface, signal) => {
                if (signal === 'InhibitorAdded' || signal === 'InhibitorRemoved')
                    callback();
            });
        return () => Gio.DBus.session.signal_unsubscribe(id);
    },
};

export const logind = {
    // [{what, who, mode}]
    async inhibitors() {
        const [list] = await call(Gio.DBus.system, LOGIND, 'ListInhibitors', null, '(a(ssssuu))');
        return list.map(([what, who, , mode]) => ({what, who, mode}));
    },
    // callback() whenever a block inhibitor comes or goes; returns the disconnect
    watch(callback) {
        const id = Gio.DBus.system.signal_subscribe(LOGIND[0], 'org.freedesktop.DBus.Properties', 'PropertiesChanged',
            LOGIND[1], LOGIND[2], Gio.DBusSignalFlags.NONE, (_bus, _sender, _path, _iface, _signal, params) => {
                const [, changed, invalidated] = params.deepUnpack();
                if ('BlockInhibited' in changed || invalidated.includes('BlockInhibited'))
                    callback();
            });
        return () => Gio.DBus.system.signal_unsubscribe(id);
    },
};

// The names of what holds the phone awake besides this part: apps by their name, services by logind's "who"
export function holders(sessionInhibitors, logindInhibitors, appName = id => id) {
    const names = [];
    for (const {appId, flags} of sessionInhibitors) {
        if ((flags & SUSPEND) && appId !== APP_ID)
            names.push(appName(appId) || appId);
    }
    for (const {what, who, mode} of logindInhibitors) {
        if (mode === 'block' && what.split(':').includes('sleep'))
            names.push(who);
    }
    return [...new Set(names.filter(n => n))];
}

export const clock = {
    now: () => GLib.get_monotonic_time() / 1000,
    later(ms, callback) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            callback();
            return GLib.SOURCE_REMOVE;
        });
        return () => GLib.source_remove(id);
    },
};

export class StayAwake {
    // Everything the shell gives is handed in, so that the decisions run outside it (tests/stayawake-test.js):
    //   makeToggle   (onTap) => {setState({own, holders, charger}), destroy()}
    //   hookPowerKey (handler) => restore or null: handler() is called on each power key press and returns true when
    //                it took the press (gsd-media-keys then does not hear of it)
    //   isLocked     () => the lock screen is up
    //   lock         () => locks the screen (and the screen saver going active blanks it)
    //   blank        () => turns the panel off; a press on the lit lock screen does that
    //   session, logind   sessionManager's and logind's shape; appName (appId) => name
    //   clock        {now() => ms, later(ms, callback) => cancel}
    constructor({makeToggle, hookPowerKey, isLocked, lock, blank, session = sessionManager, logind: login = logind,
        appName = id => id, clock: time = clock}) {
        this._session = session;
        this._logind = login;
        this._appName = appName;
        this._isLocked = isLocked;
        this._lock = lock;
        this._blank = blank;
        this._clock = time;
        this._reasons = new Map();      // its name: {until, cancel}, until Infinity while it lasts
        this._cookie = null;            // the inhibitor
        this._syncing = false;
        this._holders = [];
        this._generation = 0;
        this._toggle = makeToggle(() => this.want('switch', !this.own));
        this._unwatch = [session, login].map(s => s.watch(() => this.refresh()));
        this._restorePowerKey = hookPowerKey(() => this._powerKey());
        if (!this._restorePowerKey)
            console.error('Atoll: stay awake: the power key cannot be taken; it suspends even while held awake');
        this._show();
        this.refresh();
    }

    // the tile's own reason
    get own() {
        return this._reasons.has('switch');
    }

    // the charger's: the tile's subtitle says so, and the top bar's icon does not (it would be there all the time)
    get charger() {
        return this._reasons.has('charger');
    }

    get awake() {
        return this._reasons.size > 0 || this._holders.length > 0;
    }

    // A reason comes (on) or ends, now or lingerMs from now. A reason that lingers already never lingers longer for
    // being ended again, only shorter
    want(reason, on, lingerMs = 0) {
        const until = on ? Infinity : this._clock.now() + lingerMs;
        const before = this._reasons.get(reason);
        if (on ? before?.until !== until : before?.until > until) {
            before?.cancel?.();
            if (on || lingerMs > 0)
                this._reasons.set(reason, {until, cancel: on ? null : this._clock.later(lingerMs, () => this._end(reason))});
            else
                this._reasons.delete(reason);
            this._log();
        }
        this._sync();
        this._show();
    }

    _end(reason) {
        this._reasons.delete(reason);
        this._log();
        this._sync();
    }

    _log() {
        const reasons = [...this._reasons].map(([name, {until}]) => until === Infinity ? name
            : `${name} for ${Math.round((until - this._clock.now()) / 1000)} s`);
        console.log(`Atoll: stay awake: ${reasons.join(', ') || 'no reason'}`);
    }

    // The inhibitor follows the reasons, one call at a time: what changed while gnome-session answered is seen after
    async _sync() {
        if (this._syncing)
            return;
        this._syncing = true;
        while (this._reasons.size > 0 !== (this._cookie !== null)) {
            const cookie = this._cookie;
            this._cookie = null;
            try {
                if (cookie === null)
                    this._cookie = await this._session.inhibit();
                else
                    await this._session.uninhibit(cookie);
            } catch (e) {
                console.error(`Atoll: stay awake: ${cookie === null ? 'not held' : 'not released'}: ${e.message ?? e}`);
                if (cookie !== null)
                    continue;
                // the tile does not say on for a hold there is not; for the others the power key is still taken
                this._reasons.delete('switch');
                this._show();
                break;
            }
        }
        this._syncing = false;
    }

    // reads who else holds the phone awake; a later read wins over an earlier one that answers after it
    async refresh() {
        const generation = ++this._generation;
        const [session, login] = await Promise.allSettled([this._session.inhibitors(), this._logind.inhibitors()]);
        if (generation !== this._generation)
            return;
        for (const r of [session, login]) {
            if (r.status === 'rejected')
                console.error(`Atoll: stay awake: inhibitors not read: ${r.reason}`);
        }
        this._holders = holders(session.value ?? [], login.value ?? [], this._appName);
        this._show();
    }

    _show() {
        this._toggle?.setState({own: this.own, holders: this._holders, charger: this.charger});
    }

    // true: the press is this part's (the phone stays awake); false: gsd-media-keys suspends as before
    _powerKey() {
        if (!this.awake)
            return false;
        if (this._isLocked())
            this._blank();
        else
            this._lock();
        return true;
    }

    destroy() {
        this._generation++;
        this._unwatch.splice(0).forEach(unwatch => unwatch());
        this._restorePowerKey?.();
        this._restorePowerKey = null;
        this._reasons.forEach(({cancel}) => cancel?.());
        this._reasons.clear();
        this._sync();
        this._toggle?.destroy();
        this._toggle = null;
    }
}

// The reason "media", as Android's media session holds a wakelock: an MPRIS player on the session bus whose
// PlaybackStatus is "Playing". The audio of an app without MPRIS is not seen. How the players are watched (the bus's
// names for them, a proxy per player) is from VibeOS's extension/idleinhibit.js (https://github.com/pulpoff/vibeos),
// GPL-2.0-or-later; its rules for the screen are not carried over.
//
// A player's word alone is not enough: GNOME Podcasts 26.0 still said "Playing" eight hours after its stream had ended
// with an error, which cost a night's battery (journal of the 6T, 2027-01-01). So while one plays, the sound is looked
// at too; without any for SILENT_MS the reason ends, and it is back with the sound or when something is played anew.
export class MediaPlayers {
    // want(on, lingerMs): something plays, or nothing does any more
    // sounding() => an output runs; true as well where that is not known
    constructor(want, {bus = Gio.DBus.session, sounding = () => true, clock: time = clock} = {}) {
        this._want = want;
        this._bus = bus;
        this._sounding = sounding;
        this._clock = time;
        this._heard = null;             // when sound ran last, or the playing began; null while nothing plays
        this._cancelCheck = null;
        this._players = new Map();      // its bus name: {cancellable, proxy, id}
        this._last = null;              // the player that plays, or the last one that did
        this._handlers = new Set();
        // the sender is left open: the bus daemon signals with its own unique name
        this._ownerId = bus.signal_subscribe(null, DBUS[2], 'NameOwnerChanged', DBUS[1], MPRIS,
            Gio.DBusSignalFlags.MATCH_ARG0_NAMESPACE, (_bus, _sender, _path, _iface, _signal, params) => {
                const [name, , owner] = params.deepUnpack();
                if (owner)
                    this._add(name);
                else
                    this._remove(name);
            });
        call(bus, DBUS, 'ListNames', null, '(as)')
            .then(([names]) => names.filter(n => n.startsWith(`${MPRIS}.`)).forEach(n => this._add(n)))
            .catch(e => console.error(`Atoll: stay awake: the media players on the bus not read: ${e.message ?? e}`));
    }

    _add(name) {
        if (!this._ownerId || this._players.has(name))
            return;
        const player = {cancellable: new Gio.Cancellable(), proxy: null, id: 0};
        this._players.set(name, player);
        Gio.DBusProxy.new(this._bus, Gio.DBusProxyFlags.DO_NOT_AUTO_START, null, name, '/org/mpris/MediaPlayer2',
            `${MPRIS}.Player`, player.cancellable, (_o, res) => {
                try {
                    player.proxy = Gio.DBusProxy.new_finish(res);
                } catch {
                    return;             // gone meanwhile
                }
                player.id = player.proxy.connect('g-properties-changed', () => this._changed(name));
                this._changed(name);
            });
    }

    _remove(name) {
        const player = this._players.get(name);
        player?.cancellable.cancel();
        player?.proxy?.disconnect(player.id);
        if (this._players.delete(name))
            this._changed(name);
    }

    _changed(name) {
        this._sync();
        for (const h of [...this._handlers])
            h(name);
    }

    // callback(name) when a player came, changed or went; returns the disconnect. For other parts (callpause.js), so
    // that the players are watched once
    onChanged(callback) {
        this._handlers.add(callback);
        return () => this._handlers.delete(callback);
    }

    get names() {
        return [...this._players.keys()];
    }

    // a property of the player's, undefined where it has none or is gone
    get(name, property) {
        return this._players.get(name)?.proxy?.get_cached_property(property)?.unpack();
    }

    // Pause or Play; rejects when the player refuses or does not answer
    send(name, method) {
        return call(this._bus, [name, '/org/mpris/MediaPlayer2', `${MPRIS}.Player`], method, null, null);
    }

    _sync() {
        const plays = [...this._players].find(([, {proxy}]) =>
            proxy?.get_cached_property('PlaybackStatus')?.unpack() === 'Playing')?.[0];
        this._last = plays ?? this._last;
        if (plays) {
            this._listen();
            return;
        }
        this._cancelCheck?.();
        this._cancelCheck = null;
        this._heard = null;
        if (this._last)
            this._want(false, this._players.has(this._last) ? PAUSE_LINGER_MS : GONE_LINGER_MS);
    }

    // something says it plays: the reason holds while sound runs, and looks again until nothing plays
    _listen() {
        const now = this._clock.now();
        if (this._heard === null || this._sounding())
            this._heard = now;
        this._want(now - this._heard < SILENT_MS, 0);
        this._cancelCheck?.();
        this._cancelCheck = this._clock.later(SILENT_CHECK_MS, () => {
            this._cancelCheck = null;
            this._listen();
        });
    }

    destroy() {
        this._want = () => {};
        this._handlers.clear();
        this._bus.signal_unsubscribe(this._ownerId);
        this._ownerId = 0;
        [...this._players.keys()].forEach(name => this._remove(name));
    }
}

// GNOME's own setting for the idle suspend while plugged in (Settings, Power, Automatic Suspend), a string; the switch
// in the tile's menu is the same key. gsd-power follows it, but gsd-media-keys suspends on the power key all the same
const PLUGGED_SCHEMA = 'org.gnome.settings-daemon.plugins.power';
export const PLUGGED_KEY = 'sleep-inactive-ac-type';

// null where gnome-settings-daemon's schema is not installed (a Gio.Settings of it would end the shell)
export function pluggedSettings() {
    const schema = Gio.SettingsSchemaSource.get_default()?.lookup(PLUGGED_SCHEMA, true);
    return schema?.has_key(PLUGGED_KEY) ? new Gio.Settings({settings_schema: schema}) : null;
}

export function awakeWhenPlugged(settings) {
    return settings.get_string(PLUGGED_KEY) === 'nothing';
}

export function setAwakeWhenPlugged(settings, on) {
    settings.set_string(PLUGGED_KEY, on ? 'nothing' : 'suspend');
}

// The reason "charger": the key says so, and UPower's OnBattery is false, which gsd-power goes by too. Without an
// answer from UPower there is no reason
export class Charger {
    // want(on): plugged in and to stay awake then, or not
    constructor(want, settings, bus = Gio.DBus.system) {
        this._want = want;
        this._settings = settings;
        this._on = false;
        this._settingsId = settings.connect(`changed::${PLUGGED_KEY}`, () => this._sync());
        this._cancellable = new Gio.Cancellable();
        this._proxy = null;
        this._ids = [];
        Gio.DBusProxy.new(bus, Gio.DBusProxyFlags.DO_NOT_AUTO_START, null, 'org.freedesktop.UPower',
            '/org/freedesktop/UPower', 'org.freedesktop.UPower', this._cancellable, (_o, res) => {
                try {
                    this._proxy = Gio.DBusProxy.new_finish(res);
                } catch (e) {
                    if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.error(`Atoll: stay awake: no UPower: ${e.message ?? e}`);
                    return;
                }
                // the owner too: UPower may start later, or go
                this._ids = ['g-properties-changed', 'notify::g-name-owner']
                    .map(signal => this._proxy.connect(signal, () => this._sync()));
                this._sync();
            });
    }

    _sync() {
        const plugged = !!this._proxy?.g_name_owner &&
            this._proxy.get_cached_property('OnBattery')?.unpack() === false;
        const on = plugged && awakeWhenPlugged(this._settings);
        if (on !== this._on) {
            this._on = on;
            this._want(on);
        }
    }

    destroy() {
        this._cancellable.cancel();
        this._settings.disconnect(this._settingsId);
        this._ids.splice(0).forEach(id => this._proxy.disconnect(id));
        this._proxy = null;
    }
}
