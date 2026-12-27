// The power key wakes a phone whose panel is off, as on Android and iOS, and nothing more.
//
// gsd-media-keys takes every press for power-button-action ('suspend' on a phone). A press on the dark lock screen is
// user activity too, so gsd-power turned the panel on, and gsd-media-keys suspended the phone at once: it took a second
// press to wake it (journal of the 6T, 2026-12-15 18:10:44: PowerSaveMode 0, gsd-media-keys' suspend 80 ms later,
// PowerSaveMode 3). The shell now keeps such a press from gsd-media-keys and asks for the panel as the lock screen does
// for a notification (WakeUpScreen, which gsd-power answers).
//
// A press within WAKE_GRACE_MS after the panel came on counts as waking too: gsd-power may turn it on before the shell
// hands the key on.
//
// The panel's state comes from DisplayPanel, mutter's PowerSaveMode on D-Bus. It came from Meta.PowerSaveMode before,
// which GJS does not have (MetaPowerSave is private to mutter): the panel looked on for good, and every press went to
// gsd-media-keys (journal of the 6T, 2026-12-17: each press "panel off: false, ms since on: Infinity").
//
// The screen also goes dark before the panel is off: when the session goes idle, the screen shield fades a black
// lightbox in over ten seconds (STANDARD_FADE_TIME), and only then goes active and gsd-power turns the panel off. A
// press in that fade went to gsd-media-keys and suspended the phone (the 6T, 2026-12-17 15:03:15: the panel on for
// 65 s with idle-delay 60, "panel off: false", gsd-media-keys' suspend 72 ms later). A press while the screen fades
// is taken too; being user activity, it lifts the lightbox by itself.
//
// WakeUpScreen is not always answered. A panel that the shell turned off itself (the power key on the lit lock screen
// while Stay Awake or a call holds the phone awake, stayawaketoggle.js blankPanel()) is off behind gsd-power's back:
// gsd-power still counts the screen as on, and asked to wake it does nothing. In the owner's call on the 6T
// (2026-12-19 10:36:07, 10:36:10, 10:36:20, 10:36:28) each press was taken and asked, and the panel stayed off until
// the call ended. So WAKE_CHECK_MS after asking, a panel that is still off is turned on directly, and that is logged.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const WAKE_GRACE_MS = 500;
export const WAKE_CHECK_MS = 600;
export const DISPLAY = 'org.gnome.Mutter.DisplayConfig';
export const DISPLAY_PATH = '/org/gnome/Mutter/DisplayConfig';

// The panel as mutter's DisplayConfig tells it: PowerSaveMode 0 is on, 1 to 3 standby, suspend and off, -1 unknown.
// Read asynchronously, as mutter serves it from the shell's own main loop: until the first answer, and without
// DisplayConfig on the bus, the panel counts as on.
export class DisplayPanel {
    constructor(bus = Gio.DBus.session) {
        this._handlers = new Set();
        this._proxy = null;
        this._cancellable = new Gio.Cancellable();
        Gio.DBusProxy.new(bus, Gio.DBusProxyFlags.DO_NOT_AUTO_START, null, DISPLAY, DISPLAY_PATH, DISPLAY,
            this._cancellable, (_o, res) => {
                try {
                    this._proxy = Gio.DBusProxy.new_finish(res);
                } catch (e) {
                    if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.error(`Atoll: the panel's state is not known: ${e.message ?? e}`);
                    return;
                }
                if (!this._proxy.get_name_owner())
                    console.error(`Atoll: the panel's state is not known: no ${DISPLAY} on the bus`);
                this._id = this._proxy.connect('g-properties-changed', () => this._emit());
                this._emit();
            });
    }

    isOff() {
        return (this._proxy?.get_cached_property('PowerSaveMode')?.unpack() ?? 0) > 0;
    }

    // The panel on now: PowerSaveMode 0, set on mutter's DisplayConfig
    turnOn() {
        this._proxy?.get_connection().call(DISPLAY, DISPLAY_PATH, 'org.freedesktop.DBus.Properties', 'Set',
            new GLib.Variant('(ssv)', [DISPLAY, 'PowerSaveMode', new GLib.Variant('i', 0)]), null,
            Gio.DBusCallFlags.NONE, -1, null, (bus, res) => {
                try {
                    bus.call_finish(res);
                } catch (e) {
                    console.error(`Atoll: power key: the panel was not turned on: ${e.message ?? e}`);
                }
            });
    }

    onChanged(callback) {
        this._handlers.add(callback);
        return () => this._handlers.delete(callback);
    }

    _emit() {
        for (const h of [...this._handlers])
            h();
    }

    destroy() {
        this._cancellable.cancel();
        this._handlers.clear();
        if (this._proxy && this._id)
            this._proxy.disconnect(this._id);
        this._proxy = null;
    }
}

export class PowerKeyWake {
    // hookPowerKey (handler) => restore or null: handler() is called on each power key press and returns true when
    //                           the press is taken from gsd-media-keys
    // panel        {isOff() => the panel is off, turnOn(), onChanged(callback) => disconnect, destroy()?}, a
    //              DisplayPanel on a phone; PowerKeyWake destroys it with itself
    // fading       () => the screen fades to black while the panel is still on (the screen shield's idle lightbox)
    // wake         () => asks for the panel to come on
    // now          () => milliseconds on a monotonic clock
    // later        (ms, callback) => cancel: callback once after ms
    constructor({hookPowerKey, panel, fading = () => false, wake, now = () => GLib.get_monotonic_time() / 1000,
        later = timeout}) {
        this._panel = panel;
        this._fading = fading;
        this._wake = wake;
        this._now = now;
        this._later = later;
        this._cancelCheck = null;
        this._asking = false;
        this._onAt = -Infinity;
        this._wasOff = panel.isOff();
        this._unwatch = panel.onChanged(() => {
            const off = panel.isOff();
            if (this._wasOff && !off)
                this._onAt = this._now();
            this._wasOff = off;
        });
        this._restore = hookPowerKey(() => this._press());
        if (!this._restore)
            console.error('Atoll: power key: cannot be taken; a press on the dark screen suspends at once');
    }

    _press() {
        const off = this._panel.isOff();
        const fading = !off && !!this._fading();
        const sinceOn = this._now() - this._onAt;
        const taken = off || fading || sinceOn < WAKE_GRACE_MS;
        console.log(`Atoll: power key: panel off: ${off}, fading: ${fading}, ms since on: ${Math.round(sinceOn)}, ` +
            `taken: ${taken}`);
        if (off) {
            this._asking = true;
            try {
                this._wake();
            } finally {
                this._asking = false;
            }
            this._checkOn();
        }
        return taken;
    }

    // true while wake() runs: the panel is asked for by the key (wakescreen.js)
    get asking() {
        return this._asking;
    }

    _checkOn() {
        this._cancelCheck?.();
        this._cancelCheck = this._later(WAKE_CHECK_MS, () => {
            this._cancelCheck = null;
            if (!this._panel?.isOff())
                return;
            console.log('Atoll: power key: the panel stayed off after WakeUpScreen; turning it on');
            this._panel.turnOn?.();
        });
    }

    destroy() {
        this._cancelCheck?.();
        this._cancelCheck = null;
        this._restore?.();
        this._restore = null;
        this._unwatch?.();
        this._unwatch = null;
        this._panel?.destroy?.();
        this._panel = null;
    }
}

export function timeout(ms, callback) {
    const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        callback();
        return GLib.SOURCE_REMOVE;
    });
    return () => GLib.source_remove(id);
}
