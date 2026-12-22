// hotspot-menu.sh's automation script, inside a headless GNOME Shell in the atoll mode: HotspotToggle's menu
// (shell-atoll/hotspottoggle.js) for the models hotspot.js hands it.
//   A  none set up: one line and Hotspot Settings
//   B  off: the network name, no devices, no password, no QR code
//   C  on: the devices, the name, the "Show password" switch; the password and the QR code only with it on
//   D  an open network: no switch, the QR code at once
//   E  what the menu tells back: opening and closing, the switch (after it is done), Hotspot Settings
//   F  the lock screen, with hotspot.js's own logic over a stand-in NetworkManager: a password shown before the lock is gone
//      from the menu, there is no switch, no QR code and no Hotspot Settings, and turning the switch on is refused
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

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

const PASSWORD = 'hunter2-s3cret';
// where there is no GnomeQR typelib the menu shows no code (hotspotqr.js): then the image checks are not asked
let qrHere = true;
const ext = () => Main.extensionManager.lookup('shell@atoll');

function walk(actor, found = []) {
    found.push(actor);
    actor.get_children().forEach(c => walk(c, found));
    return found;
}
// the labels of the menu's items, one array per item, and the QR images
const lines = toggle => toggle._toggle.menu._getMenuItems().map(item => walk(item).filter(a => a instanceof St.Label).map(l => l.text));
const images = toggle => toggle._toggle.menu._getMenuItems().flatMap(item => walk(item)
    .filter(a => a instanceof St.Widget && a.content?.constructor?.name?.includes('ImageContent')));
const has = (toggle, text) => lines(toggle).some(l => l.includes(text));
const text = toggle => lines(toggle).flat().join('|');

async function main() {
    Main.screenShield.deactivate(false);
    await until(() => !Main.screenShield.locked && Main.sessionMode.currentMode === 'atoll', 30000);
    await until(() => ext()?.stateObj?._started === true, 30000);
    await sleep(300);
    const {HotspotToggle} = await import(ext().dir.get_child('hotspottoggle.js').get_uri());
    const told = [];
    const menu = {opened: o => told.push(['opened', o]), reveal: s => told.push(['reveal', s]),
        settings: () => told.push(['settings']), lockChanged: () => {}};
    const toggle = new HotspotToggle(onTap => onTap, s => s, menu);
    qrHere = !!(await import(ext().dir.get_child('hotspotqr.js').get_uri())).qrPixels('x');
    if (!qrHere)
        say('INFO', 'no GnomeQR typelib: the QR image checks are skipped');
    const base = {ssid: null, on: false, devices: null, secured: false, revealed: false, password: null, qr: null};
    const tile = toggle._toggle;

    check('the tile is in the quick settings with its id', tile.tileId === 'atoll.hotspot' &&
        Main.panel.statusArea.quickSettings.menu._grid.get_children().includes(tile));

    toggle.setMenu(base);
    check('A none set up: its line and Hotspot Settings', has(toggle, 'No hotspot set up yet') &&
        has(toggle, 'Hotspot Settings') && lines(toggle).length === 3, text(toggle));

    toggle.setMenu({...base, ssid: 'Phone', secured: true});
    check('B off: the name and Hotspot Settings, nothing else', has(toggle, 'Network name') && has(toggle, 'Phone') &&
        !has(toggle, 'Connected devices') && !has(toggle, 'Show password') && images(toggle).length === 0, text(toggle));

    const on = {...base, ssid: 'Phone', on: true, devices: 2, secured: true};
    toggle.setMenu(on);
    check('C on: devices, name, the switch; no password, no QR code', has(toggle, 'Connected devices') &&
        has(toggle, '2') && has(toggle, 'Phone') && has(toggle, 'Show password') && !has(toggle, 'Password') &&
        !text(toggle).includes(PASSWORD) && images(toggle).length === 0, text(toggle));
    toggle.setMenu({...on, devices: null});
    check('C devices unknown: the row left out', !has(toggle, 'Connected devices'), text(toggle));
    toggle.setMenu({...on, revealed: true, password: PASSWORD, qr: `WIFI:T:WPA;S:Phone;P:${PASSWORD};;`});
    const shown = images(toggle);
    check('C revealed: the password, and the QR code as an image', has(toggle, 'Password') && has(toggle, PASSWORD) &&
        (!qrHere || (shown.length === 1 && shown[0].width >= 200 && shown[0].width === shown[0].height)), text(toggle));
    toggle.setMenu({...on, devices: 0});
    check('C 0 devices is a row', has(toggle, '0') && has(toggle, 'Connected devices'));

    toggle.setMenu({...base, ssid: 'Lobby', on: true, devices: 1, qr: 'WIFI:T:nopass;S:Lobby;;'});
    check('D open: no switch, the QR code', !has(toggle, 'Show password') && (!qrHere || images(toggle).length === 1), text(toggle));

    // E: the answers
    toggle.setMenu(on);
    const switchItem = tile.menu._getMenuItems().find(i => i.constructor.name === 'PopupSwitchMenuItem');
    switchItem.toggle();
    check('E the switch: the answer comes after it is done', told.every(t => t[0] !== 'reveal'));
    await sleep(200);
    check('E and says it is on', told.some(t => t[0] === 'reveal' && t[1] === true), JSON.stringify(told));
    const settingsItem = tile.menu._getMenuItems().find(i => i.constructor.name !== 'PopupSwitchMenuItem' &&
        walk(i).some(a => a instanceof St.Label && a.text === 'Hotspot Settings'));
    settingsItem.emit('activate', null);
    check('E Hotspot Settings says so', told.some(t => t[0] === 'settings'));
    tile.menu.open(false);
    tile.menu.close(false);
    check('E opening and closing the menu say so', told.some(t => t[0] === 'opened' && t[1] === true) &&
        told.some(t => t[0] === 'opened' && t[1] === false), JSON.stringify(told.filter(t => t[0] === 'opened')));

    toggle.destroy();
    check('destroy: the tile is gone', !Main.panel.statusArea.quickSettings.menu._grid.get_children().includes(tile));

    // F: the real lock screen
    const {Hotspot} = await import(ext().dir.get_child('hotspot.js').get_uri());
    const live = {id: 'h1', ssid: 'Phone', secured: true, timestamp: 1};
    let real = null, reads = 0, settings = 0;
    const part = new Hotspot({
        nm: {onChanged: () => () => {}, hasDevice: () => true, ready: () => true, active: () => live,
            hotspots: () => [live], clients: async () => 2, wirelessEnabled: () => true,
            password: async () => {
                reads++;
                return PASSWORD;
            }},
        makeToggle: (onTap, callbacks) => (real = new HotspotToggle(onTap, s => s, callbacks)),
        openSettings: () => settings++,
    });
    part._menuOpened(true);
    part._reveal(true);
    await until(() => has(real, PASSWORD), 3000);
    check('F unlocked: the password shows', has(real, PASSWORD) && has(real, 'Hotspot Settings'), text(real));
    Main.screenShield.lock(false);
    await until(() => Main.screenShield.locked && Main.sessionMode.isLocked, 10000);
    const bare = () => has(real, 'Phone') && !text(real).includes(PASSWORD) && !has(real, 'Password') &&
        !has(real, 'Show password') && !has(real, 'Hotspot Settings') && images(real).length === 0;
    check('F locked: the name, no password, no switch, no QR code, no Settings', Main.sessionMode.isLocked && bare(), text(real));
    part._menuOpened(true);
    await until(() => has(real, 'Connected devices'), 3000);
    check('F locked: the devices', has(real, 'Connected devices') && has(real, '2'), text(real));
    const before = reads;
    real._menuCallbacks.reveal(true);
    real._menuCallbacks.settings();
    await sleep(200);
    check('F locked: refused', reads === before && settings === 0 && bare(), text(real));
    Main.screenShield.deactivate(false);
    await until(() => !Main.screenShield.locked && !Main.sessionMode.isLocked, 10000);
    check('F unlocked again: the switch is there, off', has(real, 'Show password') && has(real, 'Hotspot Settings') &&
        !text(real).includes(PASSWORD), text(real));
    let late = 0;
    real._menuCallbacks.lockChanged = () => late++;
    part.destroy();
    Main.sessionMode.emit('updated');
    check('F destroy: a later lock change reaches nothing', late === 0);

    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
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
    await main();
}
