// bootloader.sh's automation script, inside GNOME Shell started with --mode=atoll, with a stand-in for logind on the
// system bus. shell@atoll's own parts find no device tree node and no Android here (a container has none), so the script
// makes them itself, the restart to the bootloader and the one to Android, each on a phone without it and on one with it:
//   A  without: no item
//   B  with it: the item is in the power menu, and activating it opens the dialog without calling logind
//   C  Cancel: the dialog is gone, logind was not called
//   D  Restart: SetRebootParameter with the part's mode, then Reboot, in this order and nothing else
// and both together: Android before the bootloader.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';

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
async function until(cond, ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if (cond())
            return true;
        await sleep(100);
    }
    return cond();
}
const LOG = `${GLib.get_user_runtime_dir()}/login1.log`;
const calls = () => {
    try {
        return new TextDecoder().decode(GLib.file_get_contents(LOG)[1])
            .split('\n').filter(Boolean);
    } catch {
        return [];
    }
};
function tree(withMode) {
    const root = GLib.dir_make_tmp('bootloader-tree-XXXXXX');
    GLib.mkdir_with_parents(`${root}/soc/pon@800`, 0o755);
    GLib.file_set_contents(`${root}/soc/pon@800/${withMode ? 'mode-bootloader' : 'mode-recovery'}`, 'x');
    return root;
}
// what a device package writes to /etc/vibeos/android
function conf(text) {
    const file = `${GLib.dir_make_tmp('android-XXXXXX')}/android`;
    GLib.file_set_contents(file, text);
    return file;
}
function findButton(actor, label) {
    if (actor instanceof St.Button && actor.label === label)
        return actor;
    for (const child of actor.get_children()) {
        const found = findButton(child, label);
        if (found)
            return found;
    }
    return null;
}

// the shell's SystemActions asks gnome-session whether a restart is possible, and there is none in the test: a stand-in
// with the one property the parts follow
const Actions = GObject.registerClass({
    Properties: {'can-restart': GObject.ParamSpec.boolean('can-restart', null, null, GObject.ParamFlags.READWRITE, false)},
}, class Actions extends GObject.Object {});
const gettext = s => s;
const labels = menu => menu._getMenuItems().map(i => i.label?.text);

async function tryPart(menu, {name, Part, label, mode, without, withIt}) {
    const is = (letter, what, ok, detail) => check(`${name} ${letter}: ${what}`, ok, detail);
    const items = () => menu._getMenuItems().length;
    const before = items();
    const systemActions = new Actions();
    GLib.unlink(LOG);

    const none = new Part({gettext, systemActions, ...without});
    is('A', 'a phone without it gets no item', none.item === null && items() === before, `${items()} items, was ${before}`);
    none.destroy();

    const part = new Part({gettext, systemActions, ...withIt});
    is('B', 'a phone with it gets the item', part.item !== null && items() === before + 1);
    is('B', 'hidden where Restart is not available', part.item?.visible === false);
    systemActions.can_restart = true;
    is('B', 'shown where Restart is', part.item?.visible === true);
    const all = labels(menu);
    is('B', 'next to the other power choices, before the session ones',
        all.indexOf(label) > all.indexOf('Restart…') && all.indexOf(label) < all.indexOf('Log Out…'), all.join(' | '));

    part.item.activate(null);
    await until(() => part.dialog, 5000);
    is('B', 'activating it opens the confirmation dialog', part.dialog !== null);
    await sleep(500);
    is('B', 'nothing asked of logind before the answer', calls().length === 0, calls().join(','));

    findButton(part.dialog.buttonLayout, 'Cancel').emit('clicked', Clutter.get_current_event());
    await until(() => part.dialog === null, 5000);
    await sleep(500);
    is('C', 'Cancel closes the dialog and asks logind nothing', part.dialog === null && calls().length === 0,
        calls().join(','));

    part.item.activate(null);
    await until(() => part.dialog, 5000);
    findButton(part.dialog.buttonLayout, 'Restart').emit('clicked', Clutter.get_current_event());
    await until(() => calls().length >= 2, 10000);
    is('D', 'Restart sets the reboot parameter, then reboots', JSON.stringify(calls()) ===
        JSON.stringify([`SetRebootParameter ${mode}`, 'Reboot false']), calls().join(','));
    part.destroy();
    is('D', 'the item goes with the part', items() === before, `${items()} items`);
}

let started = false;
export function init() {
    if (!Main.layoutManager._startingUp) {
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            run().catch(e => {
                logError(e);
                Meta.exit(Meta.ExitCode.ERROR);
            });
            return GLib.SOURCE_REMOVE;
        });
    }
    GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 300, () => {
        if (!started) {
            say('FAIL', 'the startup never completed');
            Meta.exit(Meta.ExitCode.ERROR);
        }
        return GLib.SOURCE_REMOVE;
    });
}

export async function run() {
    if (started)
        return;
    started = true;
    Main.screenShield.deactivate(false);
    await until(() => !Main.screenShield.locked && Main.sessionMode.currentMode === 'atoll', 30000);
    const atoll = Main.extensionManager.lookup('shell@atoll');
    await until(() => atoll?.state === ExtensionState.ACTIVE && atoll.stateObj?._started, 30000);
    check('shell@atoll runs', atoll?.stateObj?._started === true);
    for (const part of ['android', 'bootloader'])
        check(`the ${part} part is among its parts`, atoll?.stateObj?._running?.includes(part),
            JSON.stringify(atoll?.stateObj?._running));

    const {RestartToBootloader} = await import(`${atoll.dir.get_uri()}/bootloader.js`);
    const {RestartToAndroid, androidMode} = await import(`${atoll.dir.get_uri()}/android.js`);
    await until(() => Main.panel.statusArea.quickSettings._system?._systemItem, 30000);
    const menu = Main.panel.statusArea.quickSettings._system._systemItem.menu;

    await tryPart(menu, {
        name: 'bootloader', Part: RestartToBootloader, label: 'Restart to Bootloader…', mode: 'bootloader',
        without: {deviceTree: tree(false)}, withIt: {deviceTree: tree(true)},
    });
    check('Android: no mode in a file with only a helper', androidMode(conf('helper=/usr/bin/x\n')) === null);
    check('Android: no mode in an empty one', androidMode(conf('reboot=\n')) === null);
    await tryPart(menu, {
        name: 'android', Part: RestartToAndroid, label: 'Restart to Android…', mode: 'recovery',
        without: {conf: '/nonexistent/android'}, withIt: {conf: conf('# Android\nreboot=recovery\n')},
    });

    const systemActions = new Actions({can_restart: true});
    const android = () => new RestartToAndroid({gettext, systemActions, conf: conf('reboot=recovery\n')});
    const bootloader = () => new RestartToBootloader({gettext, systemActions, deviceTree: tree(true)});
    for (const [name, makers] of [['Android', [android, bootloader]], ['the bootloader', [bootloader, android]]]) {
        const both = makers.map(make => make());
        const order = labels(menu);
        const at = order.indexOf('Restart to Android…');
        check(`both, ${name} added first: Android above the bootloader`, at > order.indexOf('Restart…') &&
            order.indexOf('Restart to Bootloader…') === at + 1 && at + 1 < order.indexOf('Log Out…'), order.join(' | '));
        both.forEach(part => part.destroy());
    }
    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
