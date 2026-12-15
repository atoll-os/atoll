// volumegrabs.sh's test: shell-atoll/volumegrabs.js on gjs alone, with stand-ins for the display, the shell's D-Bus
// service, the window manager and the shell's Meta, and gnome-settings-daemon's own media keys' settings.
//   A  a grab of a volume key made from now on reports its release; another key's grab does not
//   B  a grab of a volume key made before is grabbed again for its client and modes, with the release reported
//   C  given up: the service grabs as asked again
//   D  gnome-settings-daemon grabbing after the part: every volume key reports its release, and it knows the action
//   E  given up then: gnome-settings-daemon grabs the keys again, as it grabs them, and knows them all
//   F  the user's setting as it was, the others at their defaults
//   G  no settings to tell it by: the grab made again is made once more for its client and modes, no release asked
//   H  a grab its client made through the part stays as it is
//   I  the shell's D-Bus service comes late: the part waits for it, and then does its work
//   J  given up before the service came: nothing is left behind
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {VolumeGrabs, GSD_VOLUME_KEYS, MEDIA_KEYS, RETRY_MS} from '../shell-atoll/volumegrabs.js';

let failures = 0;
function check(name, ok, detail = '') {
    console.log(`TEST ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
    if (!ok)
        failures++;
}

// the shell's Meta, as the part uses it: the flags of a grab, the actions, the name of a grab's action
const META = {
    flags: {TRIGGER_RELEASE: 1 << 0, NONE: 0},
    action: {NONE: 0, ALL: 15},
    bindingName: action => `external-grab-${action}`,
};

// the volume keys' grabs on the display: each accelerator's flags, and whether gnome-settings-daemon knows its action
function volumeGrabs() {
    let next = 10;
    const display = {
        grabbed: new Map(),         // action -> {accelerator, flags}
        grab_accelerator(accelerator, flags) {
            this.grabbed.set(next, {accelerator, flags});
            return next++;
        },
        ungrab_accelerator(action) {
            return this.grabbed.delete(action);
        },
        get_keybinding_action(keycode, mask) {
            const name = {122: 'XF86AudioLowerVolume', 123: 'XF86AudioRaiseVolume'}[keycode];
            return [...this.grabbed].find(([, g]) => g.accelerator === name && mask === 0)?.[0] ?? 0;
        },
    };
    const dbus = {
        _grabbedAccelerators: new Map(),
        _grabAcceleratorForSender(accelerator, modeFlags, grabFlags, sender) {
            const action = display.grab_accelerator(accelerator, grabFlags);
            wm._allowedKeybindings[META.bindingName(action)] = modeFlags;
            this._grabbedAccelerators.set(action, sender);
            return action;
        },
        _ungrabAccelerator(action) {
            const ungrabbed = display.ungrab_accelerator(action);
            if (ungrabbed)
                this._grabbedAccelerators.delete(action);
            return ungrabbed;
        },
        _ungrabAcceleratorForSender(action, sender) {
            return this._grabbedAccelerators.get(action) === sender && this._ungrabAccelerator(action);
        },
    };
    const wm = {_allowedKeybindings: {}};
    return {display, dbus, wm};
}

// gnome-settings-daemon's media keys, as far as its volume keys go (plugins/media-keys): each key's static bindings
// and the user's, grabbed through the shell's D-Bus service for all modes and with no release asked for; the actions it
// was answered with are the ones it acts on. A change of a key's setting has it let go of the key's actions and grab
// the key again, 50 ms later (gsettings_changed_cb, keys_sync_queue)
const GSD_STATIC = {
    'volume-down': 'XF86AudioLowerVolume', 'volume-up': 'XF86AudioRaiseVolume',
    'volume-down-quiet': '<Alt>XF86AudioLowerVolume', 'volume-up-quiet': '<Alt>XF86AudioRaiseVolume',
    'volume-down-precise': '<Shift>XF86AudioLowerVolume', 'volume-up-precise': '<Shift>XF86AudioRaiseVolume',
};
class Gsd {
    constructor(dbus, sender) {
        this._dbus = dbus;
        this.sender = sender;
        // its own settings, in memory: the test must not write the user's own values
        this.settings = new Gio.Settings({
            schema_id: MEDIA_KEYS,
            backend: Gio.memory_settings_backend_new(),
        });
        this.ids = new Map();               // key -> its actions
        this.ungrabFailed = 0;
        this.grabFailed = 0;
        this.changed = 0;
        this.seen = [];                     // each value a change was told of with
        this._toSync = new Set();
        this._changedId = this.settings.connect('changed', (settings, key) => {
            if (!(key in GSD_STATIC))
                return;
            this.changed++;
            this.seen.push(settings.get_strv(key));
            this._toSync.add(key);
            this._syncId ||= GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
                this._syncId = 0;
                this._sync([...this._toSync]);
                this._toSync.clear();
                return GLib.SOURCE_REMOVE;
            });
        });
    }

    grabAll() {
        this._sync(Object.keys(GSD_STATIC));
    }

    _sync(keys) {
        for (const key of keys) {
            for (const action of this.ids.get(key) ?? [])
                this.ungrabFailed += !this._dbus._ungrabAcceleratorForSender(action, this.sender);
            this.ids.set(key, []);
        }
        for (const key of keys) {
            for (const accelerator of [GSD_STATIC[key], ...this.settings.get_strv(key)].filter(a => a)) {
                const action = this._dbus._grabAcceleratorForSender(accelerator, META.action.ALL, 0, this.sender);
                if (action)
                    this.ids.get(key).push(action);
                else
                    this.grabFailed++;
            }
        }
    }

    knows(action) {
        return [...this.ids.values()].some(actions => actions.includes(action));
    }

    // gone: told of no more changes (the settings are the whole test's)
    destroy() {
        this.settings.disconnect(this._changedId);
        if (this._syncId)
            GLib.source_remove(this._syncId);
    }
}

// the volume keys' grabs on the display: each accelerator's flags, and whether gnome-settings-daemon knows its action
function volumeGrabsNow(display, gsd) {
    const volume = /XF86Audio(Raise|Lower)Volume$/;
    return Object.fromEntries([...display.grabbed].filter(([, g]) => volume.test(g.accelerator))
        .map(([action, g]) => [g.accelerator, [g.flags, gsd.knows(action)]]).sort());
}

const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

async function main() {
    const RELEASE = META.flags.TRIGGER_RELEASE;
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

    // I: the shell's D-Bus service is made after the extensions are enabled: the part waits for it
    {
        const {display, dbus, wm} = volumeGrabs();
        let service = null;
        const grabs = new VolumeGrabs({dbus: () => service, display, wm, meta: META, settings: null});
        check('I: no service yet: nothing is grabbed', display.grabbed.size === 0, `${display.grabbed.size}`);
        service = dbus;
        await wait(RETRY_MS + 100);
        const down = dbus._grabAcceleratorForSender('XF86AudioLowerVolume', 5, 0, ':1.7');
        check('I: the service came: the volume key\'s grab reports its release',
            display.grabbed.get(down).flags === RELEASE, `flags ${display.grabbed.get(down).flags}`);
        grabs.destroy();
    }

    // J: given up before the service came: nothing is left behind
    {
        const {display, dbus, wm} = volumeGrabs();
        const grabs = new VolumeGrabs({dbus: () => null, display, wm, meta: META, settings: null});
        grabs.destroy();
        await wait(RETRY_MS + 100);
        check('J: given up before the service came: nothing was grabbed', display.grabbed.size === 0,
            `${display.grabbed.size}`);
    }

    // A: a grab of a volume key made from now on reports its release; another key's grab does not
    {
        const {display, dbus, wm} = volumeGrabs();
        const grabs = new VolumeGrabs({dbus: () => dbus, display, wm, meta: META, settings: null});
        const down = dbus._grabAcceleratorForSender('<Shift>XF86AudioLowerVolume', 5, 0, ':1.7');
        const play = dbus._grabAcceleratorForSender('XF86AudioPlay', 5, 0, ':1.7');
        check('A: a volume key\'s grab reports its release', display.grabbed.get(down).flags === RELEASE,
            `flags ${display.grabbed.get(down).flags}`);
        check('A: another key\'s grab is as asked', display.grabbed.get(play).flags === 0,
            `flags ${display.grabbed.get(play).flags}`);
        check('A: the volume key\'s action is in the released ones', grabs.released.has(down));
        check('A: the other key\'s action is not', !grabs.released.has(play));
        grabs.destroy();
    }

    // B: a grab of a volume key made before is grabbed again for its client and modes, with the release reported
    {
        const {display, dbus, wm} = volumeGrabs();
        const before = dbus._grabAcceleratorForSender('XF86AudioRaiseVolume', 5, 0, ':1.7');
        const grabs = new VolumeGrabs({dbus: () => dbus, display, wm, meta: META, settings: null});
        const up = [...display.grabbed].filter(([, g]) => g.accelerator === 'XF86AudioRaiseVolume');
        check('B: the old grab is let go', !display.grabbed.has(before));
        check('B: the key is grabbed again with the release reported',
            same(up.map(([, g]) => g.flags), [RELEASE]), `${up.map(([, g]) => g.flags)}`);
        check('B: for its client', dbus._grabbedAccelerators.get(up[0]?.[0]) === ':1.7',
            `${dbus._grabbedAccelerators.get(up[0]?.[0])}`);
        check('B: and its modes', wm._allowedKeybindings[META.bindingName(up[0]?.[0])] === 5,
            `${wm._allowedKeybindings[META.bindingName(up[0]?.[0])]}`);
        check('B: the new grab reports its release', same([...grabs.released], [up[0]?.[0]]),
            `${[...grabs.released]}`);
        grabs.destroy();
    }

    // C: given up: the service grabs as asked again
    {
        const {display, dbus, wm} = volumeGrabs();
        const grabs = new VolumeGrabs({dbus: () => dbus, display, wm, meta: META, settings: null});
        grabs.destroy();
        const later = dbus._grabAcceleratorForSender('XF86AudioLowerVolume', 5, 0, ':1.7');
        check('C: the service grabs as asked again', display.grabbed.get(later).flags === 0,
            `flags ${display.grabbed.get(later).flags}`);
    }

    // D and E: gnome-settings-daemon grabbing after the part, and the keys given back to it
    {
        const {display, dbus, wm} = volumeGrabs();
        const gsd = new Gsd(dbus, ':1.8');
        // what the user had before the part ran: the part must leave every key as it was
        const before = GSD_VOLUME_KEYS.map(k => gsd.settings.get_user_value(k));
        const grabs = new VolumeGrabs({dbus: () => dbus, display, wm, meta: META, settings: gsd.settings});
        gsd.grabAll();
        const all = (flags, known) => Object.fromEntries(Object.values(GSD_STATIC).map(a => [a, [flags, known]]).sort());
        check('D: gnome-settings-daemon grabbing after the part: every volume key reports its release, known to it',
            same(volumeGrabsNow(display, gsd), all(RELEASE, true)),
            `${JSON.stringify(volumeGrabsNow(display, gsd))}`);
        grabs.destroy();
        await wait(150);
        check('E: given up: gnome-settings-daemon grabs them again, as it grabs them, and knows them',
            same([volumeGrabsNow(display, gsd), gsd.ungrabFailed, gsd.grabFailed], [all(0, true), 0, 0]),
            `${JSON.stringify([volumeGrabsNow(display, gsd), gsd.ungrabFailed, gsd.grabFailed])}`);
        check('F: its settings as they were',
            same(GSD_VOLUME_KEYS.map(k => gsd.settings.get_user_value(k)), before),
            `${GSD_VOLUME_KEYS.map(k => gsd.settings.get_user_value(k))}`);
        gsd.destroy();
    }

    // G and H: no settings to tell gnome-settings-daemon by
    {
        const {display, dbus, wm} = volumeGrabs();
        const gsd = new Gsd(dbus, ':1.8');
        gsd.grabAll();
        const grabs = new VolumeGrabs({dbus: () => dbus, display, wm, meta: META, settings: null});
        const ctrl = dbus._grabAcceleratorForSender('<Ctrl>XF86AudioRaiseVolume', 9, 0, ':1.8');
        gsd.changed = 0;
        grabs.destroy();
        const raise = display.get_keybinding_action(123, 0);
        check('G: no settings to tell it by: volume up grabbed once more for its client and modes, no release asked',
            same([display.grabbed.get(raise).flags, dbus._grabbedAccelerators.get(raise),
                wm._allowedKeybindings[META.bindingName(raise)], gsd.changed], [0, ':1.8', META.action.ALL, 0]),
            `${JSON.stringify([display.grabbed.get(raise).flags, dbus._grabbedAccelerators.get(raise),
                wm._allowedKeybindings[META.bindingName(raise)], gsd.changed])}`);
        check('H: a grab its client made through the part stays as it is',
            display.grabbed.get(ctrl).flags === RELEASE, `flags ${display.grabbed.get(ctrl).flags}`);
        gsd.destroy();
    }

    console.log(failures ? `TEST ${failures} FAILED` : 'TEST ALL PASSED');
    if (failures)
        imports.system.exit(1);
}

await main();
