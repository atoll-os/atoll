// chassis.sh's test: shell-atoll/chassis.js on gjs alone, with stand-ins for the system bus and the extension's own
// settings.
//   A  a chassis of a phone (handset) is a handset
//   B  a chassis of a computer (desktop, laptop) is not
//   C  a chassis of neither (tablet, unknown) and none at all is a handset: the 6T must keep working
//   D  the chassis is asked of hostname1's Chassis property; a bus that cannot answer says none
//   E  the override wins over hostname1: 'handset' and 'desktop' say what the machine is
//   F  hostname1 not answering: machine-info's CHASSIS= is read (quoted or not); hostname1 wins over it; neither
//      there is a handset
import GLib from 'gi://GLib';

import {chassisFromMachineInfo, chassisOf, isHandset, isHandsetChassis} from '../shell-atoll/chassis.js';

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`TEST ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
    if (!ok)
        failures++;
}

// a bus that answers with a chassis, as hostname1 does
const busWith = chassis => ({
    call_sync: () => new GLib.Variant('(v)', [new GLib.Variant('s', chassis)]),
});
// a bus without hostname1 on it
const busWithout = {
    call_sync: () => {
        throw new Error('org.freedesktop.hostname1: no such name');
    },
};
// machine-info files: none, and ones with a CHASSIS= line
const dir = GLib.dir_make_tmp('atoll-chassis-XXXXXX');
const NONE = `${dir}/missing`;
const info = (name, text) => {
    GLib.file_set_contents(`${dir}/${name}`, text);
    return `${dir}/${name}`;
};
// the extension's own settings, with a get_string() of its own
const settingsWith = value => ({get_string: () => value});

check('A: a handset is a handset', isHandsetChassis('handset') === true);
check('B: a desktop is not a handset', isHandsetChassis('desktop') === false);
check('B: a laptop is not a handset', isHandsetChassis('laptop') === false);
check('C: a tablet is a handset', isHandsetChassis('tablet') === true);
check('C: an unknown chassis is a handset', isHandsetChassis('unknown') === true);
check('C: no chassis at all is a handset', isHandsetChassis(null) === true);
check('D: the chassis is read from hostname1', chassisOf(busWith('handset')) === 'handset');
check('D: a bus without hostname1 says no chassis', chassisOf(busWithout) === null);
check('E: hostname1 says a desktop', isHandset(null, busWith('desktop'), NONE) === false);
check('E: hostname1 says a handset', isHandset(null, busWith('handset'), NONE) === true);
check('E: no hostname1 means a handset', isHandset(null, busWithout, NONE) === true);
check("E: the override 'desktop' wins over hostname1", isHandset(settingsWith('desktop'), busWith('handset'), NONE) === false);
check("E: the override 'handset' wins over hostname1", isHandset(settingsWith('handset'), busWith('desktop'), NONE) === true);
check("E: the override 'auto' asks hostname1", isHandset(settingsWith('auto'), busWith('desktop'), NONE) === false);
// a settings object whose key is not there (an older install): the chassis is asked, not an exception
check('E: a settings without the key asks hostname1', isHandset({
    get_string: () => {
        throw new Error('Settings schema does not contain a key named "chassis"');
    },
}, busWith('desktop'), NONE) === false);

const desktop = info('desktop', 'PRETTY_HOSTNAME="Atoll"\nCHASSIS=desktop\n');
const quoted = info('quoted', "CHASSIS='laptop'\n");
const other = info('other', 'DEPLOYMENT=production\n');
check('F: machine-info CHASSIS=desktop', chassisFromMachineInfo(desktop) === 'desktop');
check('F: a quoted value', chassisFromMachineInfo(quoted) === 'laptop');
check('F: no CHASSIS= line, no file: none', chassisFromMachineInfo(other) === null &&
    chassisFromMachineInfo(NONE) === null);
check('F: hostname1 silent, machine-info says a desktop', isHandset(null, busWithout, desktop) === false);
check('F: hostname1 wins over machine-info', isHandset(null, busWith('handset'), desktop) === true);
check('F: neither: a handset', isHandset(null, busWithout, other) === true);
check("F: the override wins over machine-info", isHandset(settingsWith('handset'), busWithout, desktop) === true);

console.log(failures ? `TEST ${failures} FAILED` : 'TEST ALL PASSED');
