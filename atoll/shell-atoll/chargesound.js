// The charger's plug and unplug sounds, which gsd-power plays (the sound theme's power-plug and power-unplug, through
// libcanberra) with no switch of its own. Settings > Sound > Charging Sounds (org.gnome.shell.extensions.atoll
// charging-sounds, on by default) turns them off.
//
// Origin: VibeOS's extension/chargesound.js at 585f48f2 (https://github.com/pulpoff/vibeos), GPL-2.0-or-later, taken as
// Atoll's own part. Changed from the original: the key is in Atoll's schema; an empty .disabled file that was there
// before is let be until the switch is used; and the sounds directory's time is set at each change (below).
//
// How: a file named <event>.disabled in a sound theme's directory means "no sound for this event" to libcanberra
// (CA_ERROR_DISABLED), and the user's data directory is read before the system's. With the switch off two empty files
// are kept there, for the theme in use and for freedesktop (the one the others fall back to), and taken away when it is
// on. The files stay when the shell does not run, as the setting does.
//
// libcanberra keeps the files it found in a cache, and looks again only when a sounds directory itself is newer than
// the entry (src/cache.c, get_last_change()). A file made in a theme's directory that was there already does not change
// that time, and gsd-power would go on playing the cached sound, so it is set here.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const CHARGING_SOUNDS_KEY = 'charging-sounds';
export const EVENTS = ['power-plug', 'power-unplug'];
const FALLBACK_THEME = 'freedesktop';
const PROFILE = 'stereo';

// the files, for the theme in use (org.gnome.desktop.sound's theme-name) and freedesktop
export function disabledFiles(dataDir, theme) {
    const themes = [...new Set([theme || FALLBACK_THEME, FALLBACK_THEME])];
    return themes.flatMap(name => EVENTS.map(event =>
        GLib.build_filenamev([dataDir, 'sounds', name, PROFILE, `${event}.disabled`])));
}

export class ChargingSounds {
    // @settings Atoll's, @sound org.gnome.desktop.sound's (theme-name), @dataDir the user's data directory
    constructor({settings, sound, dataDir = GLib.get_user_data_dir()}) {
        this._settings = settings;
        this._sound = sound;
        this._sounds = GLib.build_filenamev([dataDir, 'sounds']);
        this._dataDir = dataDir;
        this._files = [];
        this._ids = [
            [settings, settings.connect(`changed::${CHARGING_SOUNDS_KEY}`, () => this._sync())],
            [sound, sound.connect('changed::theme-name', () => this._sync())],
        ];
        this._sync();
    }

    _sync() {
        const on = this._settings.get_boolean(CHARGING_SOUNDS_KEY);
        const files = disabledFiles(this._dataDir, this._sound.get_string('theme-name'));
        // a switch that was never used has made no files: an empty one there is the user's own
        if (on && !this._files.length && this._settings.get_user_value(CHARGING_SOUNDS_KEY) === null)
            return;
        let changed = false;
        // a theme that is no longer the one in use gives its files back too
        for (const file of new Set([...this._files, ...files]))
            changed = (on || !files.includes(file) ? this._remove(file) : this._make(file)) || changed;
        this._files = on ? [] : files;
        if (changed)
            this._touch();
    }

    _make(path) {
        if (GLib.file_test(path, GLib.FileTest.EXISTS))
            return false;
        try {
            GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
            GLib.file_set_contents(path, '');
            return true;
        } catch (e) {
            console.warn(`Atoll: charging sounds: ${path}: ${e.message}`);
            return false;
        }
    }

    // only an empty file; the directories that are empty after it go too, the sounds directory among them
    _remove(path) {
        try {
            if (GLib.file_get_contents(path)[1].length > 0)
                return false;
        } catch {
            return false;       // not there
        }
        if (GLib.unlink(path) !== 0)
            return false;
        for (let dir = GLib.path_get_dirname(path); dir.startsWith(this._sounds); dir = GLib.path_get_dirname(dir)) {
            if (GLib.rmdir(dir) !== 0)
                break;
        }
        return true;
    }

    _touch() {
        try {
            Gio.File.new_for_path(this._sounds).set_attribute_uint64('time::modified',
                Math.floor(GLib.get_real_time() / 1e6), Gio.FileQueryInfoFlags.NONE, null);
        } catch {
            // gone with its last file
        }
    }

    destroy() {
        for (const [object, id] of this._ids)
            object.disconnect(id);
        this._ids = [];
    }
}
