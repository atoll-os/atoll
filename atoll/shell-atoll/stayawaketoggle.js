// The Stay Awake tile (stayawake.js decides what it shows and what a tap does): GNOME's own QuickToggle in the quick
// settings, and an icon in the top bar while anything holds the phone awake. The icon is Atoll's own (Adwaita has no
// cup): icons/atoll-stay-awake-symbolic.svg, recoloured as any symbolic icon.
//
// Also the shell's side of the power key: GNOME Shell sends a grabbed accelerator to gsd-media-keys through
// shellDBus.js's _emitAcceleratorActivated(); hookPowerKey() filters that (accelerators.js, shared with the screenshot
// chord), for the power key's binding only. Several parts take the key (powerkey.js, stayawake.js): the first handler that returns
// true has the press, in the order they were hooked.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import {QuickToggle, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';

import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {addAcceleratorFilter} from './accelerators.js';
import {POWER_KEYCODE} from './stayawake.js';

export class StayAwakeToggle {
    // @onTap: called on a tap; @gettext: the extension's; @dir: the extension's directory (a Gio.File)
    constructor(onTap, gettext, dir) {
        const gicon = new Gio.FileIcon({file: dir.get_child('icons').get_child('atoll-stay-awake-symbolic.svg')});
        this._toggle = new QuickToggle({title: gettext('Stay Awake'), gicon, toggleMode: true});
        this._toggle.tileId = 'atoll.stay-awake';
        this._toggle.connect('clicked', () => onTap());
        this._indicator = new SystemIndicator();
        this._icon = this._indicator._addIndicator();
        this._icon.gicon = gicon;
        this._icon.visible = false;
        this._indicator.quickSettingsItems.push(this._toggle);
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
    }

    // own: the tile's own hold is on; holders: the names of the apps and services that hold the phone awake besides
    setState({own, holders}) {
        this._toggle.checked = own;
        this._toggle.subtitle = holders.length > 0 ? holders.join(', ') : null;
        this._icon.visible = own || holders.length > 0;
    }

    destroy() {
        this._indicator.quickSettingsItems.forEach(item => item.destroy());
        this._indicator.destroy();
    }
}

const powerKeyHandlers = [];
let removePowerKeyFilter = null;

// handler() on each press of the power key; returns the restore, or null where the shell has no such service. The
// handlers are asked in order until one takes the press; `first` puts this one before those already there
export function hookPowerKey(handler, {first = false} = {}) {
    if (powerKeyHandlers.length === 0) {
        removePowerKeyFilter = addAcceleratorFilter(Main.shellDBusService, (action, _device, _timestamp, pass) => {
            // looked up at each press: gsd-media-keys grabs its keys again when it restarts, under new actions
            const power = global.display.get_keybinding_action(POWER_KEYCODE, 0);
            if (action !== Meta.KeyBindingAction.NONE && action === power) {
                // a press with a menu open closes it first, as the screen goes off or the phone locks
                if (Main.actionMode & Shell.ActionMode.POPUP)
                    Main.panel.menuManager.activeMenu?.close(BoxPointer.PopupAnimation.NONE);
                const taken = powerKeyHandlers.some(h => h());
                // one line per press: when a press suspends the phone anyway, this says whether it was let through
                console.log(`Atoll: power key: action ${action}, handed on: ${!taken}`);
                if (taken)
                    return;
            } else if (power === Meta.KeyBindingAction.NONE) {
                console.log(`Atoll: power key: no action for keycode ${POWER_KEYCODE}; action ${action} goes on`);
            }
            pass();
        });
        if (!removePowerKeyFilter)
            return null;
        unwidenPowerKey = widenPowerKey();
    }
    if (first)
        powerKeyHandlers.unshift(handler);
    else
        powerKeyHandlers.push(handler);
    return () => {
        const i = powerKeyHandlers.indexOf(handler);
        if (i >= 0)
            powerKeyHandlers.splice(i, 1);
        if (powerKeyHandlers.length === 0) {
            removePowerKeyFilter?.();
            removePowerKeyFilter = null;
            unwidenPowerKey?.();
            unwidenPowerKey = null;
        }
    };
}

// gsd-media-keys grabs the power key for the normal desktop, the overview and the login, lock and unlock screens
// (POWER_KEYS_MODE in its shortcuts-list.h), not for POPUP: with a menu open, the pulled-down quick settings among
// them, the shell filtered the press out before anyone heard of it, and the key did nothing (the owner on the 6T,
// 2026-12-18). The power key's binding is allowed in POPUP too: the grab there now, and each grab gsd-media-keys makes
// again when it restarts (the shell allows a grabbed accelerator's modes in Main.wm.allowKeybinding()).
let unwidenPowerKey = null;

function powerBindingName() {
    const power = global.display.get_keybinding_action(POWER_KEYCODE, 0);
    return power === Meta.KeyBindingAction.NONE ? null : Meta.external_binding_name_for_action(power);
}

function widenPowerKey() {
    const wm = Main.wm;
    if (typeof wm?.allowKeybinding !== 'function' || !wm._allowedKeybindings)
        return null;
    const POPUP = Shell.ActionMode.POPUP;
    const allow = wm.allowKeybinding;
    wm.allowKeybinding = function (name, modes) {
        allow.call(this, name, name === powerBindingName() && modes !== Shell.ActionMode.NONE ? modes | POPUP : modes);
    };
    const name = powerBindingName();
    const before = name ? wm._allowedKeybindings[name] : undefined;
    if (before)
        wm._allowedKeybindings[name] = before | POPUP;
    return () => {
        delete wm.allowKeybinding;
        if (before && wm._allowedKeybindings[name] === (before | POPUP))
            wm._allowedKeybindings[name] = before;
    };
}

// The panel off now (mutter's PowerSaveMode 3, as gnome-settings-daemon blanks it): the power key on the lit lock
// screen while the phone is held awake. The next press wakes it (powerkey.js)
export function blankPanel() {
    const display = 'org.gnome.Mutter.DisplayConfig';
    Gio.DBus.session.call(display, '/org/gnome/Mutter/DisplayConfig', 'org.freedesktop.DBus.Properties', 'Set',
        new GLib.Variant('(ssv)', [display, 'PowerSaveMode', new GLib.Variant('i', 3)]), null,
        Gio.DBusCallFlags.NONE, -1, null, (bus, res) => {
            try {
                bus.call_finish(res);
            } catch (e) {
                console.error(`Atoll: power key: the panel was not turned off: ${e.message ?? e}`);
            }
        });
}

export function isLocked() {
    return !!Main.screenShield?.locked;
}

// The power key while the phone is held awake: locked at once. With the lock turned off in Settings only the panel goes off
export function lock() {
    if (new Gio.Settings({schema_id: 'org.gnome.desktop.screensaver'}).get_boolean('lock-enabled'))
        Main.screenShield?.lock(true);
    else
        blankPanel();
}
