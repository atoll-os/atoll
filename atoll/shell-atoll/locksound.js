// A sound as the screen locks and another as it unlocks. Settings > Sound > Lock Sounds (org.gnome.shell.extensions.atoll
// lock-sounds) turns them on; they are off by default.
//
// Follows VibeOS's extension/locksound.js (at 585f48f2, https://github.com/pulpoff/vibeos), GPL-2.0-or-later: when they
// are silent, and the files, LineageOS's Lock.ogg and Unlock.ogg from vibeos-sounds. That one is built on VibeOS's
// lock screen and power key, and holds GStreamer streams ready. This one watches GNOME's ScreenShield, and the
// compositor's own sound player plays (libcanberra, in a thread of its own, as an event sound).
//
// When: at ScreenShield's 'locked-changed', which is emitted as the lock is decided, and for the unlock once the lock
// screen has gone. A lock screen that is only up (the lock's delay still running) is not a lock. The state the part
// starts in makes no sound: an Atoll phone's session starts locked. (A shell without holdStartup() locks only once its
// startup is complete, extension.js's lockAtStartup(): there that lock sounds.)
//
// Silent in feedbackd's Vibrate and Silent modes, in Do Not Disturb and during a call. A muted or turned down output is
// the sound server's.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const LOCK_SOUNDS_KEY = 'lock-sounds';
export const LOCK = 'Lock.ogg';
export const UNLOCK = 'Unlock.ogg';

// vibeos-sounds' @name in @dirs, the first that has it, or null
export function lockSoundFile(name, dirs = GLib.get_system_data_dirs()) {
    return dirs.map(dir => GLib.build_filenamev([dir, 'sounds', 'vibeos', 'ui', name]))
        .find(path => GLib.file_test(path, GLib.FileTest.IS_REGULAR)) ?? null;
}

export class LockSounds {
    // @shield Main.screenShield (locked, 'locked-changed'), null on a system without a lock screen; @settings Atoll's; @notifications
    // org.gnome.desktop.notifications'; @feedbackd org.sigxcpu.feedbackd's, or null without it; @calls proximity.js's
    // ModemCalls (active, destroy()); @play a function that takes the file's path; @dirs the data dirs
    constructor({shield, settings, notifications, feedbackd, calls, play, dirs}) {
        this._shield = shield;
        this._settings = settings;
        this._notifications = notifications;
        this._feedbackd = feedbackd;
        this._calls = calls;
        this._play = play;
        this._dirs = dirs;
        this._id = shield?.connect('locked-changed', () => this._changed());
    }

    _changed() {
        if (!this._settings.get_boolean(LOCK_SOUNDS_KEY) || this._quiet())
            return;
        const file = lockSoundFile(this._shield.locked ? LOCK : UNLOCK, this._dirs);
        if (file)
            this._play(file);
    }

    _quiet() {
        return (this._feedbackd?.get_string('profile') ?? 'full') !== 'full' ||
            !this._notifications.get_boolean('show-banners') || this._calls.active;
    }

    destroy() {
        this._shield?.disconnect(this._id);
        this._calls.destroy();
    }
}

// the compositor's sound player; a sound still playing stops as the next one starts
export function shellPlayer(description) {
    let cancellable = null;
    return file => {
        cancellable?.cancel();
        cancellable = new Gio.Cancellable();
        global.display.get_sound_player().play_from_file(Gio.File.new_for_path(file), description, cancellable);
    };
}

// feedbackd's settings, or null where it is not installed
export function feedbackdSettings() {
    const schema = Gio.SettingsSchemaSource.get_default().lookup('org.sigxcpu.feedbackd', true);
    return schema?.has_key('profile') ? new Gio.Settings({settings_schema: schema}) : null;
}
