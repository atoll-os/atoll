// chargesound.sh's test: shell-atoll/chargesound.js on gjs alone, with Atoll's real schema on a memory GSettings backend
// and a data directory of its own. No sound, no shell. From VibeOS's extension/tests/charging-sound-check.js at 585f48f2
// (GPL-2.0-or-later); the switch that was never used and the sounds directory's time are Atoll's.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

import {CHARGING_SOUNDS_KEY, ChargingSounds, disabledFiles} from '../shell-atoll/chargesound.js';

let failures = 0;
function check(name, ok, detail = '') {
    print(`  ${ok ? 'ok' : 'FAIL'}: ${name} ${ok ? '' : detail}`);
    if (!ok)
        failures++;
}
const exists = path => GLib.file_test(path, GLib.FileTest.EXISTS);
// the settings' signals come from the main loop
const settle = () => {
    for (let i = 0; i < 20; i++)
        GLib.MainContext.default().iteration(false);
};
const touch = (path, text = '') => {
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
    GLib.file_set_contents(path, text);
};

const dataDir = GLib.getenv('ATOLL_TEST_DATA');
const sounds = `${dataDir}/sounds`;
const settings = new Gio.Settings({schema_id: 'org.gnome.shell.extensions.atoll'});
const sound = new Gio.Settings({schema_id: 'org.gnome.desktop.sound'});
sound.set_string('theme-name', 'freedesktop');
const freedesktop = disabledFiles(dataDir, 'freedesktop');
const ocean = disabledFiles(dataDir, 'ocean').filter(f => !freedesktop.includes(f));
const make = () => new ChargingSounds({settings, sound, dataDir});
const turn = on => {
    settings.set_boolean(CHARGING_SOUNDS_KEY, on);
    settle();
};

check('the files are where libcanberra looks', freedesktop.join() ===
    ['power-plug', 'power-unplug'].map(e => `${sounds}/freedesktop/stereo/${e}.disabled`).join(), freedesktop.join());
check('another theme has its own two beside them', ocean.length === 2, ocean.join());

// the user's own empty file, there before the switch was ever used
touch(freedesktop[0]);
let part = make();
check('never used: an empty file that is there is let be', exists(freedesktop[0]));
part.destroy();
GLib.unlink(freedesktop[0]);
GLib.rmdir(`${sounds}/freedesktop/stereo`);
GLib.rmdir(`${sounds}/freedesktop`);
GLib.rmdir(sounds);

part = make();
check('on by default: no files', !exists(sounds));
turn(false);
check('off: both files, empty', freedesktop.every(f => exists(f) && GLib.file_get_contents(f)[1].length === 0));
sound.set_string('theme-name', 'ocean');
settle();
check("another theme: its files too", [...ocean, ...freedesktop].every(exists));
sound.set_string('theme-name', 'freedesktop');
settle();
check("back: the other theme's are gone, freedesktop's stay", !ocean.some(exists) && freedesktop.every(exists));
part.destroy();
check('the files stay without the shell', freedesktop.every(exists));

// turned on while the shell did not run
settings.set_boolean(CHARGING_SOUNDS_KEY, true);
part = make();
check('on again: the files and their directories are gone', !exists(sounds));

// a reset takes them away too
turn(false);
settings.reset(CHARGING_SOUNDS_KEY);
settle();
check('reset: the files are gone', !exists(sounds));

// a theme directory that was there: libcanberra looks again only when the sounds directory is newer than its cache
touch(`${sounds}/freedesktop/stereo/bell.oga`, 'mine');
const mtime = () => Gio.File.new_for_path(sounds).query_info('time::modified', Gio.FileQueryInfoFlags.NONE, null)
    .get_attribute_uint64('time::modified');
const age = () => Gio.File.new_for_path(sounds).set_attribute_uint64('time::modified', 1000,
    Gio.FileQueryInfoFlags.NONE, null);
age();
turn(false);
check("off, in a directory that was there: the sounds directory's time is now", mtime() > 1000, `${mtime()}`);
turn(true);
check('on: a file beside them stays', exists(`${sounds}/freedesktop/stereo/bell.oga`) && !freedesktop.some(exists));

// a file of that name that is not empty is not ours
touch(freedesktop[0], 'mine');
turn(false);
turn(true);
check('a file with something in it is let be', exists(freedesktop[0]) && !exists(freedesktop[1]));

part.destroy();
turn(false);
check('destroyed: the switch is no longer followed', !exists(freedesktop[1]));

print(failures ? `${failures} failed` : 'all ok');
System.exit(failures ? 1 : 0);
