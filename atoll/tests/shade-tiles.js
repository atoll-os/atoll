// shade-tiles.sh's automation script, inside GNOME Shell started with --mode=atoll: the quick settings' tiles by id
// (shell-atoll/shadetiles.js). The grid is the shell's own; the keys are shell@atoll's GSettings.
//
//   A  the default order shows, and the system row, sliders and other items stand where they stood
//   B  an order key reorders; an id that names no tile is ignored and stays in the key
//   C  a hidden id hides its tile; a tile the system hides stays hidden when the key does not hide it
//   D  a tile added later goes after the ordered ones; an Atoll tile's id is its tileId; a toggle with a menu is a tile
//   E  disabling the extension gives the shell's own order and visibility back, enabling it again the keys'
//   F  on GNOME Shell Mobile: every built-in toggle has an id in TILE_IDS
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {QuickMenuToggle, QuickToggle, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';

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

const ext = () => Main.extensionManager.lookup('shell@atoll');
const part = () => ext().stateObj._parts[ext().stateObj._running.indexOf('shadetiles')];
const grid = () => Main.panel.statusArea.quickSettings.menu._grid;
const settings = () => ext().stateObj.getSettings();
const tiles = () => grid().get_children().filter(c => part()._records.has(c));
// the ids of the tiles in the grid's order, all of them and the shown ones
const allIds = () => tiles().map(t => part().tileId(t));
const shownIds = () => tiles().filter(t => t.visible).map(t => part().tileId(t));
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// everything that is no tile, with its index in the grid
const others = () => grid().get_children().map((c, i) => [c, i]).filter(([c]) => !part()._records.has(c));
// a tile of this test: `id` as its tileId, shown or hidden as the system asks
function addTile(id, visible = true, Toggle = QuickToggle) {
    const toggle = new Toggle({title: id});
    toggle.tileId = id;
    toggle.visible = visible;
    const indicator = new SystemIndicator();
    indicator.quickSettingsItems.push(toggle);
    Main.panel.statusArea.quickSettings.addExternalIndicator(indicator);
    return {toggle, destroy: () => {
        indicator.quickSettingsItems.forEach(i => i.destroy());
        indicator.destroy();
    }};
}
const settle = () => sleep(300);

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
    const running = () => Main.extensionManager.lookup('shell@atoll')?.stateObj?._started === true;
    await until(running, 30000);
    check('unlocked, shell@atoll running', !Main.screenShield.locked && running());
    check('the shadetiles part runs', ext().stateObj._running.includes('shadetiles'));
    // the shell fills its quick settings in the background, on a busy machine after the extension has started
    check('the quick settings have their tiles', await until(() =>
        ['dark-style', 'atoll.stay-awake'].every(id => allIds().includes(id)), 30000));
    await settle();
    say('INFO', `monitor ${Main.layoutManager.primaryMonitor.width}x${Main.layoutManager.primaryMonitor.height}, tiles ${allIds().join(' ')}`);

    // the shell's order, as the part first saw it
    const shellOrder = part().ids;
    const before = others();

    // A
    const defaults = settings().get_default_value('quick-settings-tile-order').deepUnpack();
    const expectA = defaults.filter(id => allIds().includes(id));
    const rest = allIds().filter(id => !defaults.includes(id));
    check('A: the default order shows, the tiles it does not name after it',
        equal(allIds(), [...expectA, ...rest]), `${allIds().join(' ')}`);
    check('A: the order key is at its default and the hidden key empty',
        settings().get_strv('quick-settings-hidden-tiles').length === 0 &&
        equal(settings().get_strv('quick-settings-tile-order'), defaults));
    check('A: the tiles are those of the shell and of Atoll: Atoll\'s own carry their tileId',
        allIds().includes('atoll.stay-awake'), allIds().join(' '));
    check('A: what is no tile stands where it stood', equal(others().map(([c, i]) => i), before.map(([c, i]) => i)) &&
        others().every(([c], k) => c === before[k][0]));

    // B
    const ids = allIds();
    const reversed = [...ids].reverse();
    settings().set_strv('quick-settings-tile-order', [...reversed.slice(0, 3), 'no.such.tile', ...reversed.slice(3)]);
    await settle();
    check('B: an order key reorders the tiles', equal(allIds(), reversed), allIds().join(' '));
    check('B: an id that names no tile is kept in the key', settings().get_strv('quick-settings-tile-order').includes('no.such.tile'));
    check('B: and what is no tile still stands where it stood', equal(others().map(([c, i]) => i), before.map(([c, i]) => i)));
    settings().set_strv('quick-settings-tile-order', ['atoll.stay-awake']);
    await settle();
    check('B: a tile the key names goes first, the others follow in the shell\'s order',
        equal(allIds(), ['atoll.stay-awake', ...shellOrder.filter(id => id !== 'atoll.stay-awake')]), allIds().join(' '));
    settings().reset('quick-settings-tile-order');
    await settle();
    check('B: reset gives the default order back', equal(allIds(), [...expectA, ...rest]), allIds().join(' '));

    // C
    const shown0 = shownIds();
    settings().set_strv('quick-settings-hidden-tiles', ['atoll.stay-awake', 'no.such.tile']);
    await settle();
    check('C: a hidden id hides its tile', !shownIds().includes('atoll.stay-awake') &&
        equal(shownIds(), shown0.filter(id => id !== 'atoll.stay-awake')), shownIds().join(' '));
    check('C: the other tiles keep their order', equal(allIds(), [...expectA, ...rest]));
    const sys = addTile('test.system-hidden', false);
    await settle();
    check('C: a tile the system hides is hidden', !sys.toggle.visible);
    settings().set_strv('quick-settings-hidden-tiles', ['test.system-hidden']);
    await settle();
    settings().set_strv('quick-settings-hidden-tiles', []);
    await settle();
    check('C: and stays hidden when the key does not hide it', !sys.toggle.visible);
    check('C: a tile the key stopped hiding shows again', shownIds().includes('atoll.stay-awake'));
    sys.toggle.show();
    await settle();
    check('C: a tile the system shows shows', sys.toggle.visible);
    settings().set_strv('quick-settings-hidden-tiles', ['test.system-hidden']);
    await settle();
    sys.toggle.show();
    await settle();
    check('C: the system showing a tile the key hides does not show it', !sys.toggle.visible);
    settings().set_strv('quick-settings-hidden-tiles', []);
    await settle();
    check('C: unhidden, the system\'s last wish (shown) is the tile\'s', sys.toggle.visible);
    sys.destroy();
    await settle();

    // D
    settings().set_strv('quick-settings-tile-order', ['atoll.stay-awake', 'test.late']);
    await settle();
    const late = addTile('test.late');
    await settle();
    const idsD = allIds();
    check('D: a tile added later takes its place in the key', idsD[1] === 'test.late' && idsD[0] === 'atoll.stay-awake', idsD.join(' '));
    const later = addTile('test.later');
    await settle();
    check('D: a tile the key does not name goes after the ordered ones', allIds().at(-1) === 'test.later' &&
        allIds().indexOf('test.later') > allIds().indexOf('test.late'), allIds().join(' '));
    // the network, Bluetooth and power tiles are QuickMenuToggles, which are no QuickToggles
    const withMenu = addTile('test.menu', true, QuickMenuToggle);
    settings().set_strv('quick-settings-tile-order', ['test.menu', 'atoll.stay-awake']);
    await settle();
    check('D: a toggle with a menu is a tile too', allIds()[0] === 'test.menu', allIds().join(' '));
    withMenu.destroy();
    later.destroy();
    late.destroy();
    settings().reset('quick-settings-tile-order');
    await settle();

    // a toggle of two columns (the background-apps item is one) is no tile: the shell sets the span after add_child, so
    // inside child-added it still reads as 1
    const wide = new QuickToggle({title: 'wide'});
    wide.tileId = 'test.wide';
    Main.panel.statusArea.quickSettings.menu.addItem(wide, 2);
    await settle();
    check('D: a toggle of span 2 is no tile and the part leaves it alone', !allIds().includes('test.wide') && wide.visible, allIds().join(' '));
    wide.destroy();
    await settle();

    // E: the built-in tiles (the Atoll ones go with their parts); the keys put them in the reverse of the shell's order and
    // hide the first
    const builtIn = shellOrder.filter(id => !id.startsWith('atoll.'));
    // one the system shows now (Auto Rotate is hidden where the machine has no accelerometer)
    const hideId = builtIn.find(id => shown0.includes(id));
    check('E: the shell shows a built-in tile to hide', hideId !== undefined, `${shown0.join(' ')}`);
    settings().set_strv('quick-settings-tile-order', [...builtIn].reverse());
    settings().set_strv('quick-settings-hidden-tiles', [hideId]);
    await settle();
    check('E: the keys reorder and hide the shell\'s own tiles', equal(allIds().filter(id => builtIn.includes(id)), [...builtIn].reverse()) &&
        !shownIds().includes(hideId), allIds().join(' '));
    const kept = new Map(tiles().map(t => [part().tileId(t), t]));
    ext().stateObj.disable();
    await settle();
    const left = grid().get_children().filter(c => [...kept.values()].includes(c));
    check('E: disabling the extension gives the shell\'s order back',
        equal(left.map(t => [...kept].find(([, v]) => v === t)[0]).filter(id => builtIn.includes(id)), builtIn),
        left.map(t => [...kept].find(([, v]) => v === t)[0]).join(' '));
    check('E: and the visibility the system asked for', kept.get(hideId).visible);
    ext().stateObj.enable();
    await until(running, 30000);
    await settle();
    check('E: enabling it again follows the keys', equal(allIds().filter(id => builtIn.includes(id)), [...builtIn].reverse()) &&
        !shownIds().includes(hideId), allIds().join(' '));

    // F: on GNOME Shell Mobile every toggle of the shell has an id of its own, not the name of its class
    if (Main.panel._panGesture) {
        const {TILE_IDS} = await import(ext().dir.get_child('shadetiles.js').get_uri());
        const named = tiles().filter(t => !t.tileId);
        check('F: every built-in toggle has an id in the table', named.every(t => TILE_IDS[t.constructor.name]),
            named.map(t => t.constructor.name).join(' '));
    } else {
        say('INFO', `F: not GNOME Shell Mobile; built-in toggles here: ${tiles().filter(t => !t.tileId).map(t => t.constructor.name).join(' ')}`);
    }

    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
