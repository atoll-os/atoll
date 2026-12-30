// The Hotspot tile's side of the shell (hotspot.js decides what it shows and what a tap does): GNOME's own QuickToggle
// in the quick settings, NetworkManager through libnm as the shell's network.js uses it, and Settings' Wi-Fi page.
//
// A hotspot connection is what GNOME Settings' "Turn On Wi-Fi Hotspot…" makes: Wi-Fi in mode ap. The one active on the
// phone's Wi-Fi device counts while it is activating or up, as network.js's is_hotspot does once it is up.
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import NM from 'gi://NM';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {QuickMenuToggle, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {countStations} from './hotspot.js';
import {qrPixels} from './hotspotqr.js';

Gio._promisify(NM.Client, 'new_async');
Gio._promisify(NM.Client.prototype, 'activate_connection_async');
Gio._promisify(NM.Client.prototype, 'deactivate_connection_async');
Gio._promisify(NM.Client.prototype, 'dbus_set_property');
Gio._promisify(NM.RemoteConnection.prototype, 'get_secrets_async');
Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');

// iw (the image carries it) lists a hotspot's stations from nl80211 without privileges; /usr/sbin is not on every PATH
const IW = GLib.find_program_in_path('iw') ??
    ['/usr/sbin/iw', '/sbin/iw'].find(p => GLib.file_test(p, GLib.FileTest.IS_EXECUTABLE));

function ssidText(bytes) {
    return bytes ? NM.utils_ssid_to_utf8(bytes.get_data()) || null : null;
}

// a hotspot with a key (GNOME Settings makes WPA ones); an open one has no password to show
function isSecured(connection) {
    return !!connection.get_setting_wireless_security();
}

function isHotspot(connection) {
    return connection?.get_setting_wireless()?.get_mode() === NM.SETTING_WIRELESS_MODE_AP;
}

// NetworkManager as hotspot.js asks it. Until the client is there it has no device, so the tile shows unavailable
export class NetworkManagerHotspots {
    constructor() {
        this._client = null;
        this._device = null;
        this._callbacks = new Set();
        this._cancellable = new Gio.Cancellable();
        this._init().catch(e => {
            if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                console.error(`Atoll: hotspot: no NetworkManager: ${e.message ?? e}`);
        });
    }

    async _init() {
        this._client = await NM.Client.new_async(this._cancellable);
        const changed = () => this._changed();
        this._client.connectObject(
            'device-added', () => this._pickDevice(),
            'device-removed', () => this._pickDevice(),
            'connection-added', changed,
            'connection-removed', changed,
            'active-connection-added', changed,
            'active-connection-removed', changed,
            'notify::wireless-enabled', changed,
            this);
        this._pickDevice();
    }

    _pickDevice() {
        const device = this._client.get_devices().find(d => d.device_type === NM.DeviceType.WIFI) ?? null;
        if (device !== this._device) {
            this._device?.disconnectObject(this);
            this._device = device;
            this._device?.connectObject('state-changed', () => this._changed(), this);
        }
        this._changed();
    }

    _changed() {
        for (const callback of [...this._callbacks])
            callback();
    }

    onChanged(callback) {
        this._callbacks.add(callback);
        return () => this._callbacks.delete(callback);
    }

    hasDevice() {
        return !!this._device;
    }

    ready() {
        const state = this._device?.state ?? NM.DeviceState.UNKNOWN;
        return this._client?.wireless_enabled && state >= NM.DeviceState.DISCONNECTED;
    }

    active() {
        const active = this._device?.get_active_connection();
        const connection = active?.get_connection();
        if (!isHotspot(connection))
            return null;
        return {id: connection.get_uuid(), ssid: ssidText(connection.get_setting_wireless().get_ssid()),
            secured: isSecured(connection)};
    }

    hotspots() {
        if (!this._client)
            return [];
        return this._client.get_connections().filter(isHotspot).map(c => ({
            id: c.get_uuid(),
            ssid: ssidText(c.get_setting_wireless().get_ssid()),
            secured: isSecured(c),
            timestamp: c.get_setting_connection()?.get_timestamp() ?? 0,
        }));
    }

    wirelessEnabled() {
        return !!this._client?.wireless_enabled;
    }

    enableWireless() {
        this._client?.dbus_set_property(NM.DBUS_PATH, NM.DBUS_INTERFACE, 'WirelessEnabled',
            new GLib.Variant('b', true), 2000, null).catch(e =>
            console.error(`Atoll: hotspot: Wi-Fi not turned on: ${e.message ?? e}`));
    }

    // read when asked for only: the secret stays with NetworkManager until then; never logged
    async password(id) {
        const connection = this._client?.get_connection_by_uuid(id);
        if (!connection)
            throw new Error('the connection is gone');
        const name = NM.SETTING_WIRELESS_SECURITY_SETTING_NAME;
        connection.update_secrets(name, await connection.get_secrets_async(name, null));
        return connection.get_setting_wireless_security()?.get_psk() ?? null;
    }

    // the devices connected to the active hotspot: the stations nl80211 lists for the device's interface; null where
    // that cannot be read (no iw, no interface, iw failing)
    async clients() {
        const iface = this._device?.get_iface();
        if (!IW || !iface || !this.active())
            return null;
        try {
            const process = new Gio.Subprocess({argv: [IW, 'dev', iface, 'station', 'dump'],
                flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE});
            process.init(null);
            const [stdout] = await process.communicate_utf8_async(null, this._cancellable);
            return process.get_successful() ? countStations(stdout ?? '') : null;
        } catch (e) {
            return null;
        }
    }

    async activate(id) {
        const connection = this._client?.get_connection_by_uuid(id);
        if (!connection || !this._device)
            throw new Error('the connection or the device is gone');
        await this._client.activate_connection_async(connection, this._device, null, null);
    }

    async deactivate() {
        const active = this._device?.get_active_connection();
        if (active && isHotspot(active.get_connection()))
            await this._client.deactivate_connection_async(active, null);
    }

    destroy() {
        this._cancellable.cancel();
        this._callbacks.clear();
        this._device?.disconnectObject(this);
        this._client?.disconnectObject(this);
        this._device = null;
        this._client = null;
    }
}

// a page of Settings, or the SUBPAGE of it, as network.js's launchSettingsPanel opens it; our fork keeps the pages' names
export function openSettingsPage(page, ...subpage) {
    const app = Shell.AppSystem.get_default().lookup_app('org.gnome.Settings.desktop');
    if (!app) {
        console.error('Atoll: no GNOME Settings');
        return;
    }
    const param = new GLib.Variant('av', [new GLib.Variant('(sav)', [page, subpage.map(s => new GLib.Variant('s', s))])]);
    app.activate_action('launch-panel', param, 0, -1, null).catch(e =>
        console.error(`Atoll: Settings not opened: ${e.message ?? e}`));
    Main.panel.closeQuickSettings?.();
}

export class HotspotToggle {
    // @onTap: called on a tap; @gettext: the extension's;
    // @menu: what the menu tells back, {opened(open), reveal(shown), settings(), lockChanged()} (hotspot.js)
    constructor(onTap, gettext, menu) {
        this._gettext = gettext;
        this._menuCallbacks = menu;
        this._toggle = new QuickMenuToggle({title: gettext('Hotspot'), iconName: 'network-wireless-hotspot-symbolic',
            toggleMode: true});
        this._toggle.tileId = 'atoll.hotspot';
        this._toggle.connect('clicked', () => onTap());
        this._toggle.menu.setHeader('network-wireless-hotspot-symbolic', gettext('Hotspot'));
        this._toggle.menu.connect('open-state-changed', (_menu, open) => menu.opened(open));
        this._indicator = new SystemIndicator();
        this._indicator.quickSettingsItems.push(this._toggle);
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
        this.setMenu({ssid: null, locked: this.locked});
        // the mode changes first when the screen locks, and last when it is unlocked
        this._lockIds = [[Main.sessionMode, 'updated'], [Main.screenShield, 'locked-changed']].filter(([o]) => o)
            .map(([object, signal]) => [object, object.connect(signal, () => menu.lockChanged())]);
    }

    get locked() {
        return !!(Main.sessionMode.isLocked || Main.screenShield?.locked);
    }

    // state 'on', 'off' or 'unavailable' (shown, and does not answer a tap); ssid: the subtitle while on
    setState({state, ssid}) {
        this._toggle.checked = state === 'on';
        this._toggle.subtitle = state === 'on' ? ssid : null;
        this._toggle.reactive = state !== 'unavailable';
        this._toggle.opacity = state === 'unavailable' ? 128 : 255;
    }

    // the menu for the model hotspot.js describes (ssid null: none set up). The switch is the model's, not its own: a
    // tap asks, and the model that comes back sets it
    setMenu(model) {
        const _ = this._gettext;
        const menu = this._toggle.menu;
        menu.removeAll();
        if (model.ssid === null) {
            const none = new PopupMenu.PopupMenuItem(_('No hotspot set up yet'), {reactive: false, can_focus: false});
            menu.addMenuItem(none);
        } else {
            if (model.on && model.devices !== null)
                menu.addMenuItem(this._row(_('Connected devices'), String(model.devices)));
            menu.addMenuItem(this._row(_('Network name'), model.ssid));
            if (model.on && model.secured) {
                const show = new PopupMenu.PopupSwitchMenuItem(_('Show password'), model.revealed);
                // answered after the switch is done: the model that comes back rebuilds the menu, this item with it
                show.connect('toggled', (_item, state) => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                    this._menuCallbacks.reveal(state);
                    return GLib.SOURCE_REMOVE;
                }));
                menu.addMenuItem(show);
                if (model.revealed)
                    menu.addMenuItem(this._row(_('Password'), model.password));
            }
            if (model.qr)
                this._addQr(menu, model.qr);
        }
        if (model.locked)
            return;
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        menu.addAction(_('Hotspot Settings'), () => this._menuCallbacks.settings());
    }

    _row(title, value) {
        const item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
        item.add_child(new St.Label({text: title, y_align: Clutter.ActorAlign.CENTER, x_expand: true}));
        const label = new St.Label({text: value, y_align: Clutter.ActorAlign.CENTER, x_align: Clutter.ActorAlign.END});
        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        item.add_child(label);
        return item;
    }

    _addQr(menu, text) {
        const pixels = qrPixels(text);
        if (!pixels)
            return;
        const content = St.ImageContent.new_with_preferred_size(pixels.size, pixels.size);
        content.set_bytes(global.stage.context.get_backend().get_cogl_context(), pixels.bytes,
            Cogl.PixelFormat.RGBA_8888, pixels.size, pixels.size, pixels.size * 4);
        const item = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
        item.add_child(new St.Widget({content, width: pixels.size, height: pixels.size, x_expand: true,
            x_align: Clutter.ActorAlign.CENTER, content_gravity: Clutter.ContentGravity.RESIZE_ASPECT}));
        menu.addMenuItem(item);
    }

    destroy() {
        this._lockIds.splice(0).forEach(([object, id]) => object.disconnect(id));
        this._indicator.quickSettingsItems.forEach(item => item.destroy());
        this._indicator.destroy();
    }
}
