// privacy.sh's test: shell-atoll/privacy.js on gjs alone, with a stand-in for the permission store's D-Bus service and
// the shell's own settings (org.gnome.desktop.privacy, in memory: the test must not write the user's own values).
//   A  the microphone and the camera are on: the store is told "allowed" for both
//   B  the microphone is blocked: the store is told "blocked" for the microphone, and the part says so
//   C  the camera is blocked: the store is told "blocked" for the camera, and the part says so
//   D  a switch that changes: the store is told again, and the change is reported
//   E  the store's table is the one the WirePlumber script on the phone reads
//   F  destroy(): no more is written, and a change after it is not reported
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {PrivacySwitches, STORE, STORE_PATH, TABLE} from '../shell-atoll/privacy.js';

const SCHEMA = 'org.gnome.desktop.privacy';

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`TEST ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
    if (!ok)
        failures++;
}
const flush = () => new Promise(resolve => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

function rig() {
    const t = {writes: [], changes: 0, destroyed: false};
    const dbus = {
        call(name, path, iface, method, params, replyType, flags, timeout, cancellable, callback) {
            t.writes.push({name, path, iface, method, params});
            // the store answers; the part does not wait for it
            callback({call_finish: () => null});
        },
    };
    const settings = new Gio.Settings({
        schema_id: SCHEMA,
        backend: Gio.memory_settings_backend_new(),
    });
    t.settings = settings;
    t.part = new PrivacySwitches(() => t.changes++, {settings, dbus});
    t.last = entry => [...t.writes].reverse().find(w => w.params.deepUnpack()[2] === entry);
    t.value = entry => {
        const write = t.last(entry);
        return write?.params.deepUnpack()[4][0];
    };
    return t;
}

// A
{
    const t = rig();
    check('A both switches written', t.writes.length === 2, `${t.writes.length} writes`);
    check('A the microphone is allowed', t.value('microphone') === 'allowed', `${t.value('microphone')}`);
    check('A the camera is allowed', t.value('camera') === 'allowed', `${t.value('camera')}`);
    check('A nothing is off', !t.part.micOff && !t.part.cameraOff);
    t.part.destroy();
}

// B
{
    const t = rig();
    t.settings.set_boolean('disable-microphone', true);
    check('B the microphone is written as blocked', t.value('microphone') === 'blocked', `${t.value('microphone')}`);
    check('B the part says the microphone is off', t.part.micOff);
    check('B the camera is not off', !t.part.cameraOff);
    check('B the change is reported', t.changes === 1, `${t.changes}`);
    t.part.destroy();
}

// C
{
    const t = rig();
    t.settings.set_boolean('disable-camera', true);
    check('C the camera is written as blocked', t.value('camera') === 'blocked', `${t.value('camera')}`);
    check('C the part says the camera is off', t.part.cameraOff);
    check('C the microphone is not off', !t.part.micOff);
    t.part.destroy();
}

// D
{
    const t = rig();
    t.settings.set_boolean('disable-microphone', true);
    t.settings.set_boolean('disable-microphone', false);
    check('D the switch is written again', t.value('microphone') === 'allowed', `${t.value('microphone')}`);
    check('D the change is reported', t.changes === 2, `${t.changes}`);
    t.part.destroy();
}

// E
{
    const t = rig();
    const write = t.last('microphone');
    const params = write?.params.deepUnpack() ?? [];
    check('E the store is the permission store', write?.name === STORE && write?.path === STORE_PATH &&
        write?.iface === STORE && write?.method === 'SetPermission');
    check('E the table is the one the script reads', params[0] === TABLE, `${params[0]}`);
    check('E the entry is the app "all"', params[1] === true && params[3] === 'all',
        `${params[1]} ${params[3]}`);
    t.part.destroy();
}

// F
{
    const t = rig();
    t.part.destroy();
    const before = t.writes.length;
    t.settings.set_boolean('disable-microphone', true);
    await flush();
    check('F nothing is written after destroy', t.writes.length === before, `${t.writes.length} writes`);
    check('F no change is reported after destroy', t.changes === 0, `${t.changes}`);
}

if (failures) {
    printerr(`privacy: ${failures} of the checks failed`);
    imports.system.exit(1);
}
print('privacy: all checks passed');
