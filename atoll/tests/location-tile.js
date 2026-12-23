// location-tile.sh's automation script, inside a headless GNOME Shell in the atoll mode, with a stand-in GeoClue or none.
//   A  locked: the tile shows what the setting says, and a tap changes nothing; destroyed, also before GeoClue is found,
//      nothing of it is left
//      in A and D: the tile's opacity is the shade's, and stays what the shade made it
//   B  the extension's tile, its id and its place in the default order
//   C  a tap turns the setting off and on; the setting changed elsewhere turns the tile
//   D  "In use" while GeoClue says so and the setting is on, and at no other time
//   E  one agent at GeoClue: the shell's
//   F  the extension off: no tile
//   G  without GeoClue: the part runs and there is no tile
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {getGeoclueAgent} from 'resource:///org/gnome/shell/ui/status/location.js';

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
async function until(cond, ms = 5000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if (cond())
            return true;
        await sleep(50);
    }
    return cond();
}

const ext = () => Main.extensionManager.lookup('shell@atoll');
const grid = () => Main.panel.statusArea.quickSettings.menu._grid;
const tiles = () => grid().get_children().filter(c => c.tileId === 'atoll.location');
const tile = () => tiles()[0];
const location = new Gio.Settings({schema_id: 'org.gnome.system.location'});
const enabled = () => location.get_boolean('enabled');
// a tap, as St.Button gives it to a toggle: turned over, then 'clicked'
function tap(button) {
    button.checked = !button.checked;
    button.emit('clicked', 1);
}
const ask = (method, args = null) => new Promise((resolve, reject) => Gio.DBus.system.call('org.freedesktop.GeoClue2',
    '/test/GeoClue', 'test.GeoClue', method, args, null, Gio.DBusCallFlags.NONE, -1, null, (bus, res) => {
        try {
            resolve(bus.call_finish(res).deepUnpack()[0]);
        } catch (e) {
            reject(e);
        }
    }));
const inUse = on => ask('Set', new GLib.Variant('(b)', [on]));
const looks = (t = tile()) => `checked ${t?.checked}, subtitle ${t?.subtitle}, icon ${t?.icon_name}, ` +
    `reactive ${t?.reactive}, setting ${enabled()}`;
// how strong the tile's icon is drawn, by the style alone (an insensitive one is paler)
const strength = t => (t.ensure_style(), t._icon.get_theme_node().get_foreground_color().alpha);
// the shade hides a tile outside its row with the tile's opacity: no signal the tile hears may touch it. At once, so
// that no layout comes between
function leavesOpacity(t) {
    const before = t.opacity;
    const kept = [0, 200].map(value => {
        t.opacity = value;
        getGeoclueAgent().notify('enabled');
        getGeoclueAgent().notify('in-use');
        Main.sessionMode.emit('updated');
        Main.screenShield.emit('locked-changed');
        return t.opacity;
    });
    t.opacity = before;
    return JSON.stringify(kept) === '[0,200]';
}
const ACTIVE = 'location-services-active-symbolic', DISABLED = 'location-services-disabled-symbolic';

async function main() {
    // the extension starts with the first unlock
    Main.screenShield.deactivate(false);
    await until(() => !Main.screenShield.locked && Main.sessionMode.currentMode === 'atoll', 30000);
    await until(() => ext()?.stateObj?._started === true, 30000);
    const withGeoclue = Gio.DBus.system.call_sync('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
        'NameHasOwner', new GLib.Variant('(s)', ['org.freedesktop.GeoClue2']), null, Gio.DBusCallFlags.NONE, -1,
        null).deepUnpack()[0];
    check('the part runs', ext().stateObj._running.includes('location'), ext().stateObj._running.join(' '));
    if (!withGeoclue) {
        await sleep(1000);
        check('G no GeoClue: no tile', tiles().length === 0);
        return;
    }
    location.set_boolean('enabled', true);
    await until(() => tile());

    // A. Debian's shell turns the extension off with the lock, Atoll's keeps it on (lock-keeps-extension.sh): a tile of the
    // test's own, on both
    const {LocationTile} = await import(ext().dir.get_child('locationtile.js').get_uri());
    const part = new LocationTile(s => s);
    await until(() => part._toggle);
    const own = part._toggle;
    check('A unlocked: it takes a tap', own.reactive && strength(own) === 255, `${looks(own)}, icon ${strength(own)}`);
    check("A unlocked: the shade's opacity stays", leavesOpacity(own));
    Main.screenShield.lock(false);
    await until(() => Main.screenShield.locked && Main.sessionMode.isLocked, 10000);
    check('A locked: the tile shows the setting', Main.sessionMode.isLocked && own.visible && own.checked &&
        own.icon_name === ACTIVE, looks(own));
    check('A locked: it takes no tap and looks it', !own.reactive && strength(own) < 255, `${looks(own)}, icon ${strength(own)}`);
    check("A locked: the shade's opacity stays", leavesOpacity(own));
    tap(own);
    check('A locked: a tap that came anyway changes nothing', enabled() && own.checked, looks(own));
    Main.screenShield.deactivate(false);
    await until(() => !Main.screenShield.locked && Main.sessionMode.currentMode === 'atoll', 30000);
    check('A unlocked again: it takes a tap', own.reactive && strength(own) === 255, `${looks(own)}, icon ${strength(own)}`);
    let late = 0;
    part._sync = () => late++;
    part.destroy();
    location.set_boolean('enabled', false);
    location.set_boolean('enabled', true);
    Main.sessionMode.emit('updated');
    check('A destroyed: a later change reaches nothing', late === 0, `${late}`);
    new LocationTile(s => s).destroy();
    await sleep(500);
    await until(() => ext().stateObj._started && tiles().length === 1 && tile() !== own);

    // B
    check('B one tile, titled Location', tiles().length === 1 && tile().title === 'Location');
    await sleep(300);
    const order = ext().stateObj.getSettings().get_default_value('quick-settings-tile-order').deepUnpack();
    const shown = grid().get_children().map(c => c.tileId).filter(id => id && order.includes(id));
    check('B in its place in the default order', order.includes('atoll.location') &&
        JSON.stringify(shown) === JSON.stringify(order.filter(id => shown.includes(id))), shown.join(' '));

    // C
    tap(tile());
    check('C a tap turns the location off', !enabled() && !tile().checked && tile().icon_name === DISABLED, looks());
    tap(tile());
    check('C and on again', enabled() && tile().checked && tile().icon_name === ACTIVE, looks());
    location.set_boolean('enabled', false);
    await until(() => !tile().checked);
    check('C off in Settings: the tile follows', !tile().checked && tile().icon_name === DISABLED, looks());
    location.set_boolean('enabled', true);
    await until(() => tile().checked);
    check('C on in Settings: the tile follows', tile().checked && tile().icon_name === ACTIVE, looks());

    // D
    check('D nobody asks: no subtitle', tile().subtitle === null, looks());
    await inUse(true);
    await until(() => tile().subtitle);
    check('D an app asks: "In use"', tile().subtitle === 'In use', looks());
    check("D in use: the shade's opacity stays", leavesOpacity(tile()));
    tap(tile());
    check('D turned off: no "In use", whatever GeoClue still says', tile().subtitle === null, looks());
    tap(tile());
    await inUse(false);
    await until(() => !tile().subtitle);
    check('D the app is done: no subtitle', tile().subtitle === null, looks());

    // E
    const agents = await ask('Agents');
    check("E one agent at GeoClue, the shell's own", agents === 1, `${agents}`);

    // F
    const before = tile();
    let gone = false;
    before.connect('destroy', () => (gone = true));
    Main.extensionManager.disableExtension('shell@atoll');
    await until(() => tiles().length === 0);
    check('F the extension off: no tile', tiles().length === 0 && gone);
}

let started = false;
export function init() {
    if (!Main.layoutManager._startingUp) {
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            run();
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
    try {
        await main();
    } catch (e) {
        logError(e);
        failures++;
    }
    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
