// The Hotspot tile's side of the shell (hotspot.js decides what it shows and what a tap does): GNOME's own QuickToggle
// in the quick settings, NetworkManager through libnm as the shell's network.js uses it, and Settings' Wi-Fi page.
//
// A hotspot connection is what GNOME Settings' "Turn On Wi-Fi Hotspot…" makes: Wi-Fi in mode ap. The one active on the
// phone's Wi-Fi device counts while it is activating or up, as network.js's is_hotspot does once it is up.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import NM from 'gi://NM';
import Shell from 'gi://Shell';
import {QuickToggle, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

Gio._promisify(NM.Client, 'new_async');
Gio._promisify(NM.Client.prototype, 'activate_connection_async');
Gio._promisify(NM.Client.prototype, 'deactivate_connection_async');
Gio._promisify(NM.Client.prototype, 'dbus_set_property');

function ssidText(bytes) {
    return bytes ? NM.utils_ssid_to_utf8(bytes.get_data()) || null : null;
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
        return {id: connection.get_uuid(), ssid: ssidText(connection.get_setting_wireless().get_ssid())};
    }

    hotspots() {
        if (!this._client)
            return [];
        return this._client.get_connections().filter(isHotspot).map(c => ({
            id: c.get_uuid(),
            ssid: ssidText(c.get_setting_wireless().get_ssid()),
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

// Settings' Wi-Fi page, as network.js's launchSettingsPanel opens it; our fork keeps the page's name
export function openWifiSettings() {
    const app = Shell.AppSystem.get_default().lookup_app('org.gnome.Settings.desktop');
    if (!app) {
        console.error('Atoll: hotspot: no GNOME Settings');
        return;
    }
    const param = new GLib.Variant('av', [new GLib.Variant('(sav)', ['wifi', []])]);
    app.activate_action('launch-panel', param, 0, -1, null).catch(e =>
        console.error(`Atoll: hotspot: Settings not opened: ${e.message ?? e}`));
    Main.panel.closeQuickSettings?.();
}

export class HotspotToggle {
    // @onTap: called on a tap; @gettext: the extension's
    constructor(onTap, gettext) {
        this._toggle = new QuickToggle({title: gettext('Hotspot'), iconName: 'network-wireless-hotspot-symbolic',
            toggleMode: true});
        this._toggle.tileId = 'atoll.hotspot';
        this._toggle.connect('clicked', () => onTap());
        this._indicator = new SystemIndicator();
        this._indicator.quickSettingsItems.push(this._toggle);
        Main.panel.statusArea.quickSettings.addExternalIndicator(this._indicator);
    }

    // state 'on', 'off' or 'unavailable' (shown, and does not answer a tap); ssid: the subtitle while on
    setState({state, ssid}) {
        this._toggle.checked = state === 'on';
        this._toggle.subtitle = state === 'on' ? ssid : null;
        this._toggle.reactive = state !== 'unavailable';
        this._toggle.opacity = state === 'unavailable' ? 128 : 255;
    }

    destroy() {
        this._indicator.quickSettingsItems.forEach(item => item.destroy());
        this._indicator.destroy();
    }
}
