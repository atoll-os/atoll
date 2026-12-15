// The volume keys' grabs, made to report the keys' releases.
//
// Origin: VibeOS's extension/volumegrabs.js (https://github.com/pulpoff/vibeos), GPL-2.0-or-later, copied as Atoll's
// own part. Changed from the original: the shell's own objects are given to the part (the D-Bus service, the display,
// the window manager and the shell's Meta), where the original took them from the shell's globals, and the log says
// Atoll where it said VibeOS.
//
// gnome-settings-daemon grabs the volume keys through the shell's D-Bus service (GrabAccelerators) without asking for
// their releases, since it acts on a press only, and mutter tells of a release only to a grab made with
// TRIGGER_RELEASE: the shell was never told that a volume key was let go, and a key that was held was held from its
// first press on. Here every grab of a volume key is made with TRIGGER_RELEASE: those made from now on, and those made
// before (ungrabbed and grabbed again for the same client and action modes, under a new action that
// gnome-settings-daemon is not told of, which only a part that acts on the keys acts on). `released` holds the grabs
// that report releases; only their presses count as a key that is held.
//
// Given up (the extension disabled), the keys are gnome-settings-daemon's again, grabbed as it grabs them. Only it can
// make those grabs: it acts on the actions its own GrabAccelerators call was answered with, and a grab made again here
// would be one more action it does not know, whose presses it ignores ("Could not find accelerator for accel id"). It
// grabs a key again whenever the key's setting changes (gsettings_changed_cb), so its volume keys' settings are changed
// and changed back (dconf passes a write of the value a key has on to no one), each through a value that binds the same
// keys, so that a shell that dies between the two writes leaves every key bound as it was: a key at its default is set
// to it and reset, a key the user set gets an empty binding more, which it skips (keys_sync_continue), and its value
// again. Only on a real disable: the extension stays enabled on the lock screen (metadata.json's session-modes have
// unlock-dialog), so a lock gives nothing back. The grabs made again here are let go first, since it does not know
// them; it lets go of its own. Where its settings cannot be written, the grabs made again here are made once more for
// the same client and modes, without TRIGGER_RELEASE, and its own stay as they are.
//
// The shell's D-Bus service is made after the extensions are enabled, so the part waits for it (every try 200 ms, up to
// 50 of them, as sessionswitch.js and bootloader.js do): the service is where the grabs are made.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const VOLUME = /^(<[^>]+>)*XF86Audio(Raise|Lower)Volume$/;
// the keys' XKB keycodes (evdev KEY_VOLUMEDOWN 114 and KEY_VOLUMEUP 115, + 8), to find a grab of them without a press
export const KEYCODES = [[122, 'XF86AudioLowerVolume'], [123, 'XF86AudioRaiseVolume']];
// gnome-settings-daemon's settings of the volume keys it grabs (plugins/media-keys/shortcuts-list.h)
export const MEDIA_KEYS = 'org.gnome.settings-daemon.plugins.media-keys';
export const GSD_VOLUME_KEYS = ['volume-down', 'volume-up', 'volume-down-quiet', 'volume-up-quiet', 'volume-down-precise',
    'volume-up-precise'];
// the shell's D-Bus service is made after the extensions are enabled, so the part waits for it: every try 200 ms, and
// it gives up after 50 of them (10 s), as sessionswitch.js and bootloader.js do
export const RETRY_MS = 200;
export const MAX_TRIES = 50;

export function mediaKeys() {
    const schema = Gio.SettingsSchemaSource.get_default()?.lookup(MEDIA_KEYS, true);
    return schema ? new Gio.Settings({settings_schema: schema}) : null;
}

export class VolumeGrabs {
    // @dbus: () => the shell's D-Bus service (Main.shellDBusService), or null where there is none yet;
    //        @display: the display (global.display);
    //        @wm: the window manager (Main.wm), whose _allowedKeybindings says the modes of a grab;
    //        @meta: the shell's Meta, as {flags: {TRIGGER_RELEASE, NONE}, action: {NONE},
    //               bindingName(action) => the name of a grab's action};
    //        @settings: gnome-settings-daemon's media keys' (the tests: their own, or null for none installed)
    constructor({dbus, display = global.display, wm, meta, settings = mediaKeys()} = {}) {
        this._getDbus = dbus;
        this._display = display;
        this._wm = wm;
        this._meta = meta;
        this._settings = settings;
        this.released = new Set();
        this._again = new Map();        // the grabs made again here: action -> [accelerator, modes, sender]
        this._dbus = null;
        this._own = null;
        this._wrapped = null;
        this._retryId = 0;
        this._tries = 0;
        this._attach();
    }

    // The shell's D-Bus service: it is made after the extensions are enabled, so the part waits for it
    _attach() {
        this._retryId = 0;
        const dbus = this._getDbus();
        if (!dbus) {
            if (++this._tries >= MAX_TRIES) {
                console.warn('Atoll: volume keys: no shell D-Bus service, the volume keys\' releases are not reported');
                return;
            }
            this._retryId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, RETRY_MS, () => {
                this._attach();
                return GLib.SOURCE_REMOVE;
            });
            return;
        }
        this._dbus = dbus;
        this._own = dbus._grabAcceleratorForSender;
        this._wrapped = (accelerator, modeFlags, grabFlags, sender) => {
            const volume = VOLUME.test(accelerator);
            const action = this._own.call(dbus, accelerator, modeFlags,
                volume ? grabFlags | this._meta.flags.TRIGGER_RELEASE : grabFlags, sender);
            if (volume && action !== this._meta.action.NONE)
                this.released.add(action);
            return action;
        };
        dbus._grabAcceleratorForSender = this._wrapped;

        for (const [keycode, accelerator] of KEYCODES) {
            const action = this._display.get_keybinding_action(keycode, 0);
            const sender = action ? dbus._grabbedAccelerators.get(action) : undefined;
            if (!sender || this.released.has(action))
                continue;
            const modes = this._wm?._allowedKeybindings[this._meta.bindingName(action)] ?? this._meta.action.ALL;
            const again = dbus._ungrabAccelerator(action)
                ? dbus._grabAcceleratorForSender(accelerator, modes, this._meta.flags.NONE, sender)
                : this._meta.action.NONE;
            if (again === this._meta.action.NONE)
                console.error(`Atoll: volume keys: ${accelerator}: its grab could not be made again to report releases`);
            else
                this._again.set(again, [accelerator, modes, sender]);
        }
    }

    // gnome-settings-daemon's volume keys' settings that it can be told of by a change (lists of bindings), or []
    _gsdKeys() {
        const schema = this._settings?.settings_schema;
        return schema ? GSD_VOLUME_KEYS.filter(k => schema.has_key(k) && this._settings.is_writable(k) &&
            schema.get_key(k).get_value_type().dup_string() === 'as') : [];
    }

    destroy() {
        if (this._retryId) {
            GLib.source_remove(this._retryId);
            this._retryId = 0;
        }
        const dbus = this._dbus;
        if (!dbus)
            return;                    // the shell's D-Bus service never came: nothing was grabbed, nothing to give back
        if (dbus._grabAcceleratorForSender === this._wrapped)
            dbus._grabAcceleratorForSender = this._own;
        // the grabs here that are still there: none (the keys never grabbed, their client gone), nothing to give back
        const held = [...this.released].filter(action => dbus._grabbedAccelerators.has(action));
        if (!held.length)
            return;
        const again = held.filter(action => this._again.has(action));
        const keys = this._gsdKeys();
        if (!keys.length) {
            for (const action of again) {
                const [accelerator, modes, sender] = this._again.get(action);
                if (!dbus._ungrabAccelerator(action) ||
                    dbus._grabAcceleratorForSender(accelerator, modes, this._meta.flags.NONE, sender) ===
                        this._meta.action.NONE)
                    console.error(`Atoll: volume keys: ${accelerator}: its grab could not be made again as its client made it`);
            }
            return;
        }
        for (const action of again)
            dbus._ungrabAccelerator(action);
        for (const key of keys) {
            const user = this._settings.get_user_value(key);
            if (user) {
                this._settings.set_strv(key, [...user.deepUnpack(), '']);
                this._settings.set_value(key, user);
            } else {
                this._settings.set_value(key, this._settings.get_default_value(key));
                this._settings.reset(key);
            }
        }
        console.log('Atoll: volume keys: gnome-settings-daemon told to grab them again, as it grabs them');
    }
}
