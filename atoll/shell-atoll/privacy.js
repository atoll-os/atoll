// Settings' Microphone and Camera switches (Security and privacy) for every app: org.gnome.desktop.privacy
// disable-microphone and disable-camera, mirrored into the permission store ("vibeos-privacy"/"microphone" and
// "vibeos-privacy"/"camera", app "all": "blocked" or "allowed"), which vibeos-sandbox's WirePlumber script
// (sandbox-access.lua) watches: while one is blocked, no PipeWire client but PipeWire's and WirePlumber's own sees a
// microphone (or a camera) or gets linked to one, and the links one had are taken away.
//
// Origin: VibeOS's extension/privacy.js (https://github.com/pulpoff/vibeos), GPL-2.0-or-later, copied as Atoll's
// own part. Changed from the original: the store's table keeps the name the WirePlumber script on the phone reads
// ("vibeos-privacy"), so that the script needs no change of its own; the settings and the store are given to the
// part, so that the test can stand in for them; the blocked state is asked of the part, not read from the settings
// again.
//
// The camera portal refuses by itself (its lockdown reads disable-camera), so the camera half of this is for the
// PipeWire clients the portal does not know: the camera of a sandboxed app, which the portal does not ask about.
// The microphone half is for every client: nothing in GNOME reads disable-microphone, so without this the switch
// changes nothing at all.
//
// The store keeps the last state across a restart, and this writes it again whenever the shell starts or a switch
// changes.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const STORE = 'org.freedesktop.impl.portal.PermissionStore';
export const STORE_PATH = '/org/freedesktop/impl/portal/PermissionStore';
// the table the WirePlumber script on the phone reads: sandbox-access.lua's PRIVACY_TABLE
export const TABLE = 'vibeos-privacy';
// the key each entry follows
export const ENTRIES = {microphone: 'disable-microphone', camera: 'disable-camera'};

export class PrivacySwitches {
    // @changed: called after either switch changed
    constructor(changed, {settings, dbus} = {}) {
        this._changed = changed;
        this._cancellable = new Gio.Cancellable();
        const schema = Gio.SettingsSchemaSource.get_default()?.lookup('org.gnome.desktop.privacy', true);
        this._settings = settings ?? (schema ? new Gio.Settings({settings_schema: schema}) : null);
        this._dbus = dbus ?? Gio.DBus.session;
        this._keys = Object.entries(ENTRIES).filter(([, key]) => this._settings ?
            (this._settings.settings_schema?.has_key(key) ?? true) : false);
        this._watchIds = [];
        for (const [entry, key] of this._keys) {
            const id = this._settings.connect(`changed::${key}`, () => {
                this._mirror(entry, key);
                this._changed();
            });
            this._watchIds.push(id);
            this._mirror(entry, key);
        }
    }

    // is the microphone blocked for every app
    get micOff() {
        return this._blocked('microphone');
    }

    // is the camera blocked for every app
    get cameraOff() {
        return this._blocked('camera');
    }

    _blocked(entry) {
        const key = ENTRIES[entry];
        return this._keys.some(([e]) => e === entry) && this._settings.get_boolean(key);
    }

    _mirror(entry, key) {
        const value = this._settings.get_boolean(key) ? 'blocked' : 'allowed';
        this._dbus.call(STORE, STORE_PATH, STORE, 'SetPermission',
            new GLib.Variant('(sbssas)', [TABLE, true, entry, 'all', [value]]), null,
            Gio.DBusCallFlags.NONE, -1, this._cancellable, (bus, res) => {
                try {
                    bus.call_finish(res);
                } catch (e) {
                    if (!e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                        console.error(`Atoll: privacy: the ${entry} switch not written: ${e.message ?? e}`);
                }
            });
    }

    destroy() {
        // the store keeps the state: the switches go on holding without the shell
        this._cancellable.cancel();
        for (const id of this._watchIds ?? [])
            this._settings?.disconnect(id);
        this._watchIds = [];
    }
}
