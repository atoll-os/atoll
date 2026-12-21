// volumegrabs.sh's second test, against a real dconf: a process other than the one writing (as gnome-settings-daemon
// is) must hear of every volume key, or it grabs that key anew never. dconf merges writes queued one after another.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {VolumeGrabs, GSD_VOLUME_KEYS, MEDIA_KEYS, mediaKeys} from '../shell-atoll/volumegrabs.js';

const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

const settings = mediaKeys();
const keys = GSD_VOLUME_KEYS.filter(k => settings.settings_schema.has_key(k));
const before = keys.map(k => settings.get_user_value(k));

const monitor = Gio.Subprocess.new(['stdbuf', '-oL', 'gsettings', 'monitor', MEDIA_KEYS],
    Gio.SubprocessFlags.STDOUT_PIPE);
const out = new Gio.DataInputStream({base_stream: monitor.get_stdout_pipe()});
const heard = new Set();
const read = () => out.read_line_async(GLib.PRIORITY_DEFAULT, null, (stream, res) => {
    const [line] = stream.read_line_finish_utf8(res);
    if (line === null)
        return;
    heard.add(line.split(':')[0]);
    read();
});
read();
await wait(1000);

// a volume key grabbed before the part is there
const dbus = {
    _grabbedAccelerators: new Map([[7, ':1.8']]),
    _grabAcceleratorForSender: () => 0,
};
const display = {get_keybinding_action: keycode => keycode === 122 ? 7 : 0};
const grabs = new VolumeGrabs({dbus: () => dbus, display, meta: {flags: {TRIGGER_RELEASE: 1}, action: {NONE: 0}},
    settings});
await wait(1000);
monitor.force_exit();

const missed = keys.filter(k => !heard.has(k));
const changed = keys.filter((k, i) => `${settings.get_user_value(k)}` !== `${before[i]}`);
const ok = keys.length > 0 && !missed.length && !changed.length;
console.log(`TEST ${ok ? 'PASS' : 'FAIL'} K: another process hears of every volume key, and its settings are as they ` +
    `were (missed: ${missed}; changed: ${changed})`);
grabs.destroy();
if (!ok)
    imports.system.exit(1);
