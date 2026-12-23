// The Location tile: Settings' Location Services switch (org.gnome.system.location enabled) in GNOME's quick settings,
// on every machine that has GeoClue. It goes through the shell's own GeoClue agent (status/location.js), the one that
// answers GeoClue with that switch, asks the person once per Flatpak app and shows the arrow in the top bar while an app has
// the location: the tile adds no second agent, dialog or indicator.
//
// "In use" under the title is GeoClue's own InUse: an app has asked for the location and has not stopped, whether there
// is a position yet or not.
//
// On the lock screen the tile shows and does not answer: the switch is over every app's access to where the phone is, and
// whoever holds a locked phone is not known to be its owner. GNOME's agent would take the change from anybody.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {QuickToggle, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';

import * as LocationStatus from 'resource:///org/gnome/shell/ui/status/location.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const GEOCLUE = 'org.freedesktop.GeoClue2';

// whether GeoClue runs, or starts when it is asked. @bus: the system bus
async function hasGeoclue(bus, cancellable) {
    for (const method of ['ListActivatableNames', 'ListNames']) {
        const names = await new Promise((resolve, reject) => bus.call('org.freedesktop.DBus', '/org/freedesktop/DBus',
            'org.freedesktop.DBus', method, null, new GLib.VariantType('(as)'), Gio.DBusCallFlags.NONE, -1, cancellable,
            (_bus, res) => {
                try {
                    resolve(bus.call_finish(res).deepUnpack()[0]);
                } catch (e) {
                    reject(e);
                }
            }));
        if (names.includes(GEOCLUE))
            return true;
    }
    return false;
}

export class LocationTile {
    // @gettext: the extension's
    constructor(gettext) {
        this._gettext = gettext;
        this._cancellable = new Gio.Cancellable();
        this._ids = [];
        this._toggle = null;
        hasGeoclue(Gio.DBus.system, this._cancellable).then(there => {
            if (there && !this._cancellable.is_cancelled())
                this._add();
        }).catch(e => {
            if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                console.error(`Atoll: location: no tile: ${e.message ?? e}`);
        });
    }

    _add() {
        this._agent = LocationStatus.getGeoclueAgent();
        this._toggle = new QuickToggle({title: this._gettext('Location'), toggleMode: true});
        this._toggle.tileId = 'atoll.location';
        this._toggle.connect('clicked', () => {
            if (!this._locked)
                this._agent.enabled = !this._agent.enabled;
            // the button turned itself over; it shows what the setting says
            this._sync();
        });
        this._indicator = new SystemIndicator();
        this._indicator.quickSettingsItems.push(this._toggle);
        for (const [object, signal] of [[this._agent, 'notify::enabled'], [this._agent, 'notify::in-use'],
            [Main.sessionMode, 'updated'], [Main.screenShield, 'locked-changed']]) {
            if (object)
                this._ids.push([object, object.connect(signal, () => this._sync())]);
        }
        this._sync();
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
    }

    get _locked() {
        return !!(Main.sessionMode.isLocked || Main.screenShield?.locked);
    }

    _sync() {
        const on = this._agent.enabled;
        this._toggle.set({
            checked: on,
            iconName: on ? 'location-services-active-symbolic' : 'location-services-disabled-symbolic',
            subtitle: on && this._agent.inUse ? this._gettext('In use') : null,
            // an insensitive tile's text and icon are at half strength in GNOME's style. Not the tile's opacity: that is the
            // shade's, which hides a tile outside the collapsed row with it (shadelayout.js, shadeedit.js)
            reactive: !this._locked,
        });
    }

    destroy() {
        this._cancellable.cancel();
        this._ids.splice(0).forEach(([object, id]) => object.disconnect(id));
        this._toggle?.destroy();
        this._indicator?.destroy();
        this._toggle = null;
    }
}
