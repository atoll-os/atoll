// Whether this machine is a handset: logind's chassis (the org.freedesktop.hostname1 property Chassis, which
// systemd-hostnamed fills from the hardware) says 'handset' on a phone and 'desktop' or 'laptop' on a computer.
//
// Atoll is a distribution for phones and for desktops, and the shell's phone parts (the torch, the bootloader, the
// session switch) mean nothing on a computer. The parts that carry {phoneOnly: true} are skipped there.
//
// Where hostname1 does not answer in time, /etc/machine-info's CHASSIS= is read instead: hostnamed takes the chassis
// from there first, and the image sets it (CHASSIS=desktop on the desktop image). In CI's qemu, hostnamed was started
// by the call itself and missed the 2 s once (atoll-os/atoll#154, 2026-12-19): the desktop then ran every phone part.
//
// The fallback is a handset: hostname1 is not everywhere (a container, a system without systemd-hostnamed), and the
// OnePlus 6T is the device Atoll is made for. A machine whose chassis is unknown is a handset as well: only a chassis
// that says a computer says otherwise.
//
// The override is the extension's own GSettings key 'chassis' ('auto', 'handset', 'desktop' or 'laptop'), for a
// machine whose chassis is not what it should be.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export const HOSTNAME = 'org.freedesktop.hostname1';
export const HOSTNAME_PATH = '/org/freedesktop/hostname1';
export const HOSTNAME_IFACE = 'org.freedesktop.hostname1';
export const PROPERTIES_IFACE = 'org.freedesktop.DBus.Properties';
export const PROPERTY = 'Chassis';

// the chassis of a handset
export const HANDSET = 'handset';
// the chassis of a computer: a desktop or a laptop
export const COMPUTERS = ['desktop', 'laptop'];
// the override's values: 'auto' asks hostname1, the others say it
export const AUTO = 'auto';
export const KEY = 'chassis';
export const SCHEMA = 'org.gnome.shell.extensions.atoll';
// how long hostname1 may take to answer, in milliseconds. The call is synchronous, so this is how long the shell's
// startup waits at most: a bus without hostnamed answers at once (the name is not there).
export const TIMEOUT = 2000;

// The chassis hostname1 reports, or null when it cannot be reached (no hostnamed, a bus without it, no answer)
// @bus: a Gio.DBusConnection (the system bus); @timeout: milliseconds
export const MACHINE_INFO = '/etc/machine-info';

// CHASSIS= of a machine-info file (systemd's machine-info(5): shell-style KEY=VALUE lines, the value maybe quoted),
// or null where the file or the key is not there
export function chassisFromMachineInfo(path = MACHINE_INFO) {
    try {
        const [, bytes] = GLib.file_get_contents(path);
        for (const line of new TextDecoder().decode(bytes).split('\n')) {
            const m = line.trim().match(/^CHASSIS=(["']?)([^"']*)\1$/);
            if (m)
                return m[2] || null;
        }
    } catch {
        // no such file: no chassis
    }
    return null;
}

export function chassisOf(bus = Gio.DBus.system, timeout = TIMEOUT) {
    try {
        // the property is asked of org.freedesktop.DBus.Properties, which every object with properties has
        const reply = bus.call_sync(HOSTNAME, HOSTNAME_PATH, PROPERTIES_IFACE, 'Get',
            new GLib.Variant('(ss)', [HOSTNAME_IFACE, PROPERTY]), new GLib.VariantType('(v)'),
            Gio.DBusCallFlags.NONE, timeout, null);
        // the answer is a variant of the property's own type: a string here
        return reply.deepUnpack()[0].deepUnpack();
    } catch (e) {
        console.log(`Atoll: chassis: hostname1 did not answer: ${e.message ?? e}`);
        return null;
    }
}

// Whether a chassis says a handset: 'handset' does, 'desktop' and 'laptop' do not, and every other value (and none
// at all) does: the 6T must keep working.
export function isHandsetChassis(chassis) {
    if (chassis === null || chassis === undefined)
        return true;
    const value = `${chassis}`.toLowerCase();
    if (value === HANDSET)
        return true;
    return !COMPUTERS.includes(value);
}

// Whether this machine is a handset: the override first ('auto', 'handset', 'desktop' or 'laptop'), then hostname1's
// chassis, then machine-info's. @settings: the extension's own GSettings (a get_string() of its own); @bus: a
// Gio.DBusConnection; @machineInfo: the machine-info file
export function isHandset(settings = null, bus = Gio.DBus.system, machineInfo = MACHINE_INFO) {
    let override = AUTO;
    try {
        override = settings ? settings.get_string(KEY) : AUTO;
    } catch {
        // an installed schema without the key (an older install): the chassis is asked, as it is without an override
        override = AUTO;
    }
    if (override && override !== AUTO) {
        const forced = override.toLowerCase();
        if (forced === HANDSET)
            return true;
        if (COMPUTERS.includes(forced))
            return false;
    }
    return isHandsetChassis(chassisOf(bus) ?? chassisFromMachineInfo(machineInfo));
}
