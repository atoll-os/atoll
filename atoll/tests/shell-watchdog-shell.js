// shell-watchdog-shell.sh's automation script, inside GNOME Shell Mobile. It ends in an endless loop: "NOT KILLED" is said
// only if nobody ended the shell. The limits are read from the log of the stand-in for systemd (shell-watchdog-systemd.py).
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const DIR = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
const say = (...a) => console.log(['TEST', ...a].join(' '));
let failures = 0;
function check(name, ok, detail = '') {
    say(ok ? 'PASS' : 'FAIL', name, detail);
    if (!ok)
        failures++;
}
const sleep = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));
const heard = () => {
    try {
        return new TextDecoder().decode(Gio.File.new_for_path(`${DIR}/notify.log`).load_contents(null)[1]).trim().split('\n');
    } catch {
        return [];
    }
};
const limit = () => heard().findLast(l => l.startsWith('LIMIT')) ?? 'none';
const beats = () => heard().filter(l => l === 'BEAT').length;
function block(seconds) {
    const end = GLib.get_monotonic_time() + seconds * 1e6;
    while (GLib.get_monotonic_time() < end)
        ;
}

// GNOME Shell connects to the end of its start only once this file is loaded. If the start was faster, it never calls run()
export function init() {
    if (!Main.layoutManager._startingUp)
        run().catch(logError).finally(() => global.context.terminate());
}

export async function run() {
    if (!Main.screenShield?._phoneCalls) {
        say('SKIP no phone calls in this shell: not GNOME Shell Mobile');
        return;
    }
    const watched = GLib.file_test(`${DIR}/watched`, GLib.FileTest.EXISTS);
    await sleep(3000);
    check('it says that it is ready', heard().includes('READY'));
    if (!watched) {
        await sleep(3000);
        check('without a limit it says nothing else', heard().length === 1, heard().join(', '));
        say(failures ? `${failures} FAILED` : 'ALL PASSED');
        return;
    }
    check('it sets the limit', limit() === 'LIMIT 12', limit());
    check('its settings are not handed on to apps', !['NOTIFY_SOCKET', 'GNOME_SHELL_WATCHDOG_SEC',
        'GNOME_SHELL_WATCHDOG_CALL_SEC', 'GNOME_SHELL_WATCHDOG_DELAY_SEC'].some(name => GLib.getenv(name) !== null));

    const calls = Main.screenShield._phoneCalls;
    calls._states.set('/test', 1);
    calls.emit('changed');
    await sleep(300);
    check('a call: the shorter limit', limit() === 'LIMIT 10', limit());
    const before = beats();
    await sleep(5000);
    check('signs of life every 2 s', beats() - before >= 2 && beats() - before <= 3, `${beats() - before} in 5 s`);
    block(7);
    await sleep(500);
    check('busy for 7 s: not ended', !heard().some(l => l.startsWith('KILLED')));

    Main.screenShield._loginManager.emit('prepare-for-sleep', true);
    await sleep(300);
    check('about to sleep: ten minutes', limit() === 'LIMIT 600', limit());
    Main.screenShield._loginManager.emit('prepare-for-sleep', false);
    await sleep(300);
    check('awake: the limit as before', limit() === 'LIMIT 10', limit());

    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    say('the loop');
    block(20);
    say('NOT KILLED');
}
