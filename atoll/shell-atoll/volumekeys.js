// The volume keys for the app in front that asks for them, as a camera does for its shutter: vibeos.Shell's
// TakeVolumeKeys(app_id, take) (keyboardshell.js has the interface). While such an app has the focus, the press of a
// volume key activates its GApplication action "volume-key" with 1 for up and -1 for down, and changes no volume.
//
// After VibeOS's shell extension (extension/service.js's TakeVolumeKeys and extension/volume.js's _takeVolumeKeys, of
// 0f50fa0b), GPL-3.0-or-later; Copyright 2026 pulpoff and Pascal Garber. The method, the action and its values are the
// same, so an app works with both shells. Atoll's differences:
// - The caller has to be the app of the window in front. VibeOS goes by the app id the caller says. Here the caller's
//   process is the window's, or, in a Flatpak sandbox, where the bus sees xdg-dbus-proxy's process, the caller owns the
//   sandbox's app id on the bus (the proxy lets no app own another's). Anyone else gets AccessDenied.
// - One app has the keys at most, and it loses them with the focus: it asks again when its window is active again. It
//   also loses them by leaving the bus, so also by a crash.
// - The keys stay the volume's on the lock screen, with the panel off, under the shell's own dialogs, menus and overview,
//   during a call and while a call, an alarm or a timer rings: a person who reaches for them then wants it quieter.
// - What repeats while a key is held goes where its press went, and an app hears of the press alone.
// The filter comes after the screenshot chord's (accelerators.js), so volume down with power is still a screenshot, and
// volume down alone arrives 150 ms late; and before rolevolumes.js, which would change the volume.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {addAcceleratorFilter} from './accelerators.js';

// xkb keycodes on Wayland: evdev's KEY_VOLUMEDOWN (114) and KEY_VOLUMEUP (115) + 8
const KEYCODES = [[122, -1], [123, 1]];

function ask(method, name, type) {
    return new Promise((resolve, reject) => Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus',
        'org.freedesktop.DBus', method, new GLib.Variant('(s)', [name]), new GLib.VariantType(type),
        Gio.DBusCallFlags.NONE, -1, null, (bus, res) => {
            try {
                resolve(bus.call_finish(res).deepUnpack()[0]);
            } catch (e) {
                reject(e);
            }
        }));
}

// whether the bus name `sender` is the app `appId`, whose window this is
async function isAppOf(window, appId, sender) {
    const app = Shell.WindowTracker.get_default().get_window_app(window);
    if (app?.get_id()?.replace(/\.desktop$/, '') !== appId)
        return false;
    const sandboxed = window.get_sandboxed_app_id();
    try {
        if (sandboxed)
            return sandboxed === appId && await ask('GetNameOwner', appId, '(s)') === sender;
        return await ask('GetConnectionUnixProcessID', sender, '(u)') === window.get_pid();
    } catch {
        return false;       // gone already
    }
}

export class VolumeKeys {
    // shell    keyboardshell.js's KeyboardShell, whose TakeVolumeKeys comes here
    // calls    [{active, ready, onChanged}], proximity.js's ModemCalls: ringing ones count
    // panel    {isOff()}, powerkey.js's DisplayPanel
    // ringing  () => the ringtone or an alarm sounds
    constructor({shell, calls, panel, ringing, service = Main.shellDBusService}) {
        this._shell = shell;
        this._calls = calls;
        this._panel = panel;
        this._ringing = ringing;
        this._claim = null;             // {appId, sender, window, watch}
        this._asking = new Map();       // a caller's bus name: its request that is being looked at
        this._repeated = false;         // the key event that came last was a repeat
        this._taken = new Set();        // accelerators whose press went to an app
        this._callsKnown = false;
        Promise.all(calls.map(c => c.ready)).then(() => (this._callsKnown = true)).catch(logError);
        global.display.connectObject('notify::focus-window', () => {
            if (this._claim && this._claim.window !== global.display.focus_window)
                this._release();
        }, this);
        // the event is there only at the press; the chord passes volume down on later
        this._removeFilters = [
            addAcceleratorFilter(service, (_action, _device, _timestamp, pass) => {
                const event = Clutter.get_current_event();
                this._repeated = !!event && !!(event.get_flags() & Clutter.EventFlags.FLAG_REPEATED);
                pass();
            }, {first: true}),
            addAcceleratorFilter(service, (action, _device, _timestamp, pass) => {
                if (!this._key(action))
                    pass();
            }),
        ];
        shell.volumeKeys = this;
    }

    // TakeVolumeKeys(app_id, take)
    async take(appId, take, invocation) {
        const sender = invocation.get_sender();
        if (!take) {
            this._asking.delete(sender);
            if (this._claim?.sender === sender)
                this._release();
            invocation.return_value(null);
            return;
        }
        const window = global.display.focus_window;
        const request = {};
        this._asking.set(sender, request);
        const is = !!window && await isAppOf(window, appId, sender);
        // given back, asked again or ended (destroy) meanwhile
        const current = this._asking.get(sender) === request;
        if (current)
            this._asking.delete(sender);
        if (!is || !current || global.display.focus_window !== window) {
            invocation.return_dbus_error('org.freedesktop.DBus.Error.AccessDenied',
                'The volume keys are for the app whose window has the focus');
            return;
        }
        this._release();
        const claim = this._claim = {appId, sender, window, watch: 0};
        claim.watch = Gio.bus_watch_name_on_connection(invocation.get_connection(), sender,
            Gio.BusNameWatcherFlags.NONE, null, () => {
                if (this._claim === claim)
                    this._release();
            });
        console.log(`Atoll: ${appId} has the volume keys while it is in front`);
        invocation.return_value(null);
    }

    _release() {
        const claim = this._claim;
        this._claim = null;
        if (claim)
            Gio.bus_unwatch_name(claim.watch);
    }

    _allowed() {
        return !Main.sessionMode.isLocked && !Main.screenShield?.locked && !Main.screenShield?.active &&
            Main.actionMode === Shell.ActionMode.NORMAL && !this._panel.isOff() &&
            this._callsKnown && !this._calls.some(c => c.active) && !this._ringing();
    }

    // takes the press of a volume key for the app
    _key(action) {
        if (action === Meta.KeyBindingAction.NONE)
            return false;
        // looked up at each press: gnome-settings-daemon grabs its keys again when it restarts
        const direction = KEYCODES.find(([code]) => global.display.get_keybinding_action(code, 0) === action)?.[1];
        if (!direction)
            return false;
        if (this._repeated)
            return this._taken.has(action);
        this._taken.delete(action);
        if (!this._claim || !this._allowed())
            return false;
        this._taken.add(action);
        const {appId, sender} = this._claim;
        // the GApplication's object path, made of its id as GLib does
        const path = `/${appId.replaceAll('.', '/').replaceAll('-', '_')}`;
        Gio.DBus.session.call(sender, path, 'org.freedesktop.Application', 'ActivateAction',
            new GLib.Variant('(sava{sv})', ['volume-key', [new GLib.Variant('i', direction)], {}]),
            null, Gio.DBusCallFlags.NO_AUTO_START, -1, null, null);
        return true;
    }

    destroy() {
        if (this._shell.volumeKeys === this)
            this._shell.volumeKeys = null;
        this._asking.clear();
        this._release();
        global.display.disconnectObject(this);
        this._removeFilters.forEach(remove => remove?.());
        this._removeFilters = [];
    }
}
