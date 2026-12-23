// The Stay Awake tile (stayawake.js decides what it shows and what a tap does): GNOME's own QuickToggle in the quick
// settings, on a phone with a menu (the switch for the charger, and Settings' Power page), and an icon in the top bar
// while anything but the charger holds the phone awake. The icon is Atoll's own (Adwaita has no cup):
// icons/atoll-stay-awake-symbolic.svg, recoloured as any symbolic icon.
//
// Also the shell's side of the power key: GNOME Shell sends a grabbed accelerator to gsd-media-keys through
// shellDBus.js's _emitAcceleratorActivated(); hookPowerKey() filters that (accelerators.js, shared with the screenshot
// chord), for the power key's binding only. Several parts take the key (powerkey.js, stayawake.js): the first handler that returns
// true has the press, in the order they were hooked.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import {QuickMenuToggle, QuickToggle, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';

import * as BoxPointer from 'resource:///org/gnome/shell/ui/boxpointer.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {addAcceleratorFilter} from './accelerators.js';
import {PLUGGED_KEY, POWER_KEYCODE, awakeWhenPlugged, setAwakeWhenPlugged} from './stayawake.js';

export class StayAwakeToggle {
    // @onTap: called on a tap; @gettext: the extension's; @dir: the extension's directory (a Gio.File);
    // @menu: null for none, or {plugged: pluggedSettings(), openSettings()}
    constructor(onTap, gettext, dir, menu = null) {
        this._gettext = gettext;
        const gicon = new Gio.FileIcon({file: dir.get_child('icons').get_child('atoll-stay-awake-symbolic.svg')});
        const Toggle = menu ? QuickMenuToggle : QuickToggle;
        // short, as the menu's arrow leaves little room for it on a phone; the screen reader has the whole name, on the
        // button that takes the tap (the first of a tile with a menu) and in the edit mode (shadeedit.js)
        this._toggle = new Toggle({title: gettext('Awake'), gicon, toggleMode: true});
        const button = menu ? this._toggle._box?.get_first_child() : this._toggle;
        this._toggle.fullTitle = gettext('Stay Awake');
        button?.set_accessible_name(this._toggle.fullTitle);
        this._toggle.tileId = 'atoll.stay-awake';
        this._toggle.connect('clicked', () => onTap());
        this._watched = [];
        if (menu)
            this._fillMenu(menu, gicon);
        this._indicator = new SystemIndicator();
        this._icon = this._indicator._addIndicator();
        this._icon.gicon = gicon;
        this._icon.visible = false;
        this._indicator.quickSettingsItems.push(this._toggle);
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
    }

    _fillMenu({plugged, openSettings}, gicon) {
        const _ = this._gettext;
        const {menu} = this._toggle;
        menu.setHeader(gicon, this._toggle.fullTitle);
        const item = new PopupMenu.PopupSwitchMenuItem(_('When plugged in'), awakeWhenPlugged(plugged));
        item.connect('toggled', (_item, on) => setAwakeWhenPlugged(plugged, on));
        menu.addMenuItem(item);
        const separator = new PopupMenu.PopupSeparatorMenuItem();
        menu.addMenuItem(separator);
        const settings = menu.addAction(_('Power Settings'), openSettings);
        // Settings does not open over the lock screen
        const syncLock = () => {
            separator.visible = settings.visible = !(Main.sessionMode.isLocked || Main.screenShield?.locked);
        };
        syncLock();
        this._watched = [
            [plugged, `changed::${PLUGGED_KEY}`, () => item.setToggleState(awakeWhenPlugged(plugged))],
            [Main.sessionMode, 'updated', syncLock],
            [Main.screenShield, 'locked-changed', syncLock],
        ].filter(([object]) => object).map(([object, signal, callback]) => [object, object.connect(signal, callback)]);
    }

    // own: the tile's own hold is on; holders: the names of the apps and services that hold the phone awake besides;
    // charger: the charger does
    setState({own, holders, charger}) {
        this._toggle.checked = own;
        this._toggle.subtitle = holders.length > 0 ? holders.join(', ')
            : charger ? this._gettext('Plugged in') : null;
        this._icon.visible = own || holders.length > 0;
    }

    destroy() {
        this._watched.splice(0).forEach(([object, id]) => object.disconnect(id));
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
