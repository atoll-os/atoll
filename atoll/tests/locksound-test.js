// locksound.sh's test: shell-atoll/locksound.js on gjs alone, with stand-ins for ScreenShield, the settings, the calls
// and the player.
import GLib from 'gi://GLib';
import System from 'system';

import {LOCK, LockSounds, UNLOCK, lockSoundFile} from '../shell-atoll/locksound.js';

let failures = 0;
function check(name, ok, detail = '') {
    print(`  ${ok ? 'ok' : 'FAIL'}: ${name} ${ok ? '' : detail}`);
    if (!ok)
        failures++;
}

const root = GLib.getenv('ATOLL_TEST_DATA');
const put = path => {
    GLib.mkdir_with_parents(GLib.path_get_dirname(`${root}/${path}`), 0o755);
    GLib.file_set_contents(`${root}/${path}`, 'a sound');
    return `${root}/${path}`;
};
const lock = put('b/sounds/vibeos/ui/Lock.ogg');
const unlock = put('b/sounds/vibeos/ui/Unlock.ogg');
const dirs = [`${root}/a`, `${root}/b`];
check('the files are found in the data directory that has them',
    lockSoundFile(LOCK, dirs) === lock && lockSoundFile(UNLOCK, dirs) === unlock);
check('none where vibeos-sounds is not installed', lockSoundFile(LOCK, [`${root}/a`]) === null);

function rig({on = true, locked = false, profile = 'full', banners = true, call = false, feedbackd = true,
    shield = true, dataDirs = dirs} = {}) {
    const t = {on, profile, banners, played: [], handler: null, callsDestroyed: false};
    t.shield = {
        locked,
        connect: (signal, handler) => {
            t.handler = signal === 'locked-changed' ? handler : null;
            return 7;
        },
        disconnect: id => {
            if (id === 7)
                t.handler = null;
        },
    };
    t.set = value => {
        t.shield.locked = value;
        t.handler?.();
    };
    t.calls = {active: call, destroy: () => (t.callsDestroyed = true)};
    t.part = new LockSounds({
        shield: shield ? t.shield : null,
        settings: {get_boolean: key => key === 'lock-sounds' && t.on},
        notifications: {get_boolean: key => key === 'show-banners' && t.banners},
        feedbackd: feedbackd ? {get_string: () => t.profile} : null,
        calls: t.calls,
        play: file => t.played.push(file),
        dirs: dataDirs,
    });
    return t;
}

let t = rig({locked: true});
check('the lock the session starts in makes no sound', t.played.length === 0);
t.set(false);
check('the unlock sound as the screen unlocks', t.played.join() === unlock, t.played.join());
t.set(true);
check('the lock sound as it locks', t.played.join() === `${unlock},${lock}`, t.played.join());
t.on = false;
t.set(false);
check('switched off: silent, at once', t.played.length === 2, t.played.join());
t.on = true;
t.part.destroy();
check('destroyed: the lock screen and the calls are let go', t.handler === null && t.callsDestroyed);

for (const [name, options, sounds] of [
    ['Vibrate', {profile: 'quiet'}, 0],
    ['Silent', {profile: 'silent'}, 0],
    ['Do Not Disturb', {banners: false}, 0],
    ['a call', {call: true}, 0],
    ['no feedbackd', {feedbackd: false}, 1],
    ['no vibeos-sounds', {dataDirs: [`${root}/a`]}, 0],
]) {
    t = rig(options);
    t.set(true);
    check(`${name}: ${sounds ? 'a sound' : 'silent'}`, t.played.length === sounds, t.played.join());
}
t = rig({shield: false});
t.part.destroy();
check('a system without a lock screen: nothing to follow', t.handler === null);

print(failures ? `${failures} failed` : 'all ok');
System.exit(failures ? 1 : 0);
