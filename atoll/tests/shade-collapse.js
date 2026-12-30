// shade-collapse.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll: the quick settings' shade in
// two stages (shell-atoll/shadecollapse.js), with a virtual touchscreen of this shell's own.
//
// At the phone's size (the XSMALL size class):
//   A  the shape check passes; the shade opens collapsed, from a short pull and from a long one
//   B  the row is the first tiles of the shown order themselves, as many as the formula gives, round; a tap on one toggles it
//   C  the handle toggles; without animations the state switches at once
//   D  a long press on a button expands the shade and opens the tile's menu under its tile; a menu opened collapsed
//      expands the shade first
//   E  closing resets: the shade opens collapsed again
//   F  touch on the shade: a pull down expands, a push up collapses, the next push up closes; a flick up from expanded
//      only collapses
//   G  with notifications that fill the list: a push up on the collapsed shade's list scrolls it; a pull down on the
//      list at its top expands; a push up on the expanded shade's list collapses and does not scroll
//   H  neither state changes the shell's action mode or adds a grab (what the power key's handlers depend on)
//   I  with a private field gone, the part stays off, says which field, and the shade still opens and closes
//   J  disabling the extension leaves the shell's shade: its layout manager, the column spans, its pan handlers
//   M  a long press on a tile opens its page in Settings, collapsed and expanded, and closes the shade: from the tile's own
//      entry for Settings, or by its id. It is no tap, a finger that moves is no long press, and a tile without a page keeps
//      what it did (D)
//   K  over the lock screen: the same stages; a long press opens no Settings; after closing the shade a swipe up brings up the unlock prompt
// On a large monitor:
//   L  no collapse: no row, no handle, the shell's layout manager, the grid shows when the shade opens
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Layout from 'resource:///org/gnome/shell/ui/layout.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {QuickMenuToggle, QuickToggle, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';

const say = (...a) => console.log(['TEST', ...a].join(' '));
let failures = 0;
function check(name, ok, detail = '') {
    say(ok ? 'PASS' : 'FAIL', name, detail);
    if (!ok)
        failures++;
}
const info = (...a) => say('INFO', ...a);
const sleep = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));
async function until(cond, ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if (cond())
            return true;
        await sleep(50);
    }
    return cond();
}

let device = null;
const now = () => GLib.get_monotonic_time();
function touchscreen() {
    device ??= global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    return device;
}
async function swipe(from, to, ms) {
    touchscreen().notify_touch_down(now(), 0, ...from);
    const steps = Math.max(2, Math.round(ms / 16));
    for (let i = 1; i <= steps; i++) {
        await sleep(16);
        touchscreen().notify_touch_motion(now(), 0, from[0] + (to[0] - from[0]) * i / steps,
            from[1] + (to[1] - from[1]) * i / steps);
    }
    await sleep(16);
    touchscreen().notify_touch_up(now(), 0);
}
async function press(at, ms) {
    touchscreen().notify_touch_down(now(), 0, ...at);
    await sleep(ms);
    touchscreen().notify_touch_up(now(), 0);
}
const tap = at => press(at, 60);

const ext = () => Main.extensionManager.lookup('shell@atoll');
const running = () => ext()?.stateObj?._started === true;
const part = () => ext().stateObj._parts[ext().stateObj._running.indexOf('shadecollapse')];
const menu = () => Main.panel.statusArea.quickSettings.menu;
const grid = () => menu()._grid;
const settings = () => ext().stateObj.getSettings();
const extents = actor => {
    const e = actor.get_transformed_extents();
    return {x: e.get_x(), y: e.get_y(), w: e.get_width(), h: e.get_height()};
};
const centre = actor => {
    const e = extents(actor);
    return [e.x + e.w / 2, e.y + e.h / 2];
};
const monitor = () => Main.layoutManager.primaryMonitor;
// a tap is handled a frame later: wait for a stage, not just for no animation
const settled = () => sleep(100).then(() => until(() => !part().settling && [0, 1].includes(part()._expansion), 3000))
    .then(() => sleep(200));

async function pullDown(long = false) {
    const {x, y, width, height} = monitor();
    await swipe([x + width / 2, y + 5], [x + width / 2, y + height * (long ? 0.95 : 0.5)], 300);
    await until(() => menu().isOpen, 3000);
    await sleep(600);
}
async function closeMenu() {
    menu().close({animate: false});
    await until(() => !menu().isOpen, 3000);
    await sleep(300);
}
// a vertical swipe on the open sheet, from the actor's centre (or FROM) by DY
async function swipeOn(actor, dy, ms = 300, from = null) {
    const [cx, cy] = from ?? centre(actor);
    await swipe([cx, cy], [cx, Math.clamp(cy + dy, monitor().y + 2, monitor().y + monitor().height - 2)], ms);
    await sleep(100);
    await until(() => !part().settling && !menu().box.get_transition('translation-y'), 3000);
    await sleep(300);
}

// the pages of Settings opened since the last call (shade-collapse.sh's stand-in writes them), and forget them
function opened() {
    const file = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('opened');
    const text = new TextDecoder().decode(file.load_contents(null)[1]).trim();
    file.replace_contents('', null, false, Gio.FileCreateFlags.NONE, null);
    return text;
}

const indicators = [];
function addTile(id, Toggle = QuickToggle) {
    const toggle = new Toggle({title: id, iconName: 'emblem-system-symbolic', toggleMode: true});
    toggle.tileId = id;
    const indicator = new SystemIndicator();
    indicator.quickSettingsItems.push(toggle);
    Main.panel.statusArea.quickSettings.addExternalIndicator(indicator);
    indicators.push(indicator);
    return toggle;
}
let isTile = null;
const shownTiles = () => grid().get_children().filter(c => c.visible && isTile(grid(), c));

function addNotifications(n) {
    Main.messageTray.bannerBlocked = true;
    for (let i = 0; i < n; i++) {
        const source = new MessageTray.Source({title: `Test ${i}`, iconName: 'dialog-information-symbolic'});
        Main.messageTray.add(source);
        source.addNotification(new MessageTray.Notification({
            source, title: `Test notification ${i}`, body: 'A notification to fill the list',
            urgency: MessageTray.Urgency.LOW,
        }));
    }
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
    GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 500, () => {
        if (!started) {
            say('FAIL', 'the startup never completed');
            Meta.exit(Meta.ExitCode.ERROR);
        }
        return GLib.SOURCE_REMOVE;
    });
}

async function step(name, fn) {
    try {
        await fn();
    } catch (e) {
        check(`${name} threw`, false, `${e}\n${e.stack}`);
    }
    if (menu().isOpen)
        await closeMenu();
}

async function phone() {
    const {rowCount} = await import(ext().dir.get_child('shademorph.js').get_uri());
    ({isTile} = await import(ext().dir.get_child('shadetiles.js').get_uri()));
    check('A: the shape check passes on GNOME Shell Mobile', part().active && part().missing === null,
        `active ${part().active} missing ${part().missing}`);
    if (!part().active)
        return;
    const shellLayout = part()._shellLayout;
    // a headless shell renders in software and so has no animations: forced on, the eased path is the one measured
    global.force_animations = true;
    await until(() => St.Settings.get().enable_animations, 2000);
    info(`animations ${St.Settings.get().enable_animations} (forced)`);

    // tiles of this test first: one with a menu, then eight plain ones
    const withMenu = addTile('test.menu', QuickMenuToggle);
    withMenu.menuEnabled = true;
    withMenu.menu.setHeader('emblem-system-symbolic', 'Test menu');
    for (let i = 0; i < 3; i++)
        withMenu.menu.addAction(`Item ${i}`, () => {});
    const plain = [...Array(8).keys()].map(i => addTile(`test.t${i}`));
    settings().set_strv('quick-settings-tile-order', ['test.menu', ...plain.map(t => t.tileId)]);
    await sleep(500);

    await step('A', async () => {
        await pullDown();
        check('A: a pull from the top bar opens the shade collapsed', part().state === 'collapsed' &&
            grid().height === part().rowTiles[0].height && part().handle.visible, `state ${part().state} grid ${grid().height} row ${part().rowTiles.map(t => `${t.tileId}:${t.height}/${t.get_preferred_height(-1)[1]}`)}`);
        await closeMenu();
        await pullDown(true);
        check('A: a long pull ends collapsed too', part().state === 'collapsed', `state ${part().state}`);
    });

    await step('B', async () => {
        if (!menu().isOpen)
            await pullDown();
        const row = part().rowTiles;
        const size = row[0]?.height;
        const g = extents(grid());
        const expected = rowCount(g.w, size);
        info(`B: row ${Math.round(g.w)} px wide, buttons ${size} px, ${row.length} of them`);
        check('B: the row has as many buttons as the formula gives', row.length === expected &&
            expected >= 4 && expected <= 8, `${row.length}, formula ${expected}`);
        const tileHeight = withMenu.get_preferred_height(-1)[1];
        check('B: a button is as high as a tile and square', row.every(t => Math.abs(t.height - tileHeight) <= 1 &&
            Math.abs(t.width - t.height) <= 1), `buttons ${row.map(t => `${t.width}x${t.height}`)}, tile ${tileHeight}`);
        const first = shownTiles().slice(0, expected);
        check('B: the row is the first tiles of the shown order', row.every((t, i) => t === first[i]),
            row.map(t => t.tileId ?? t.constructor.name).join(' '));
        const [l, r] = [extents(row[0]), extents(row.at(-1))];
        check('B: the row has the margins of the grid and goes from side to side', g.x > 0 && Math.abs(l.x - g.x) <= 1 &&
            Math.abs(r.x + r.w - g.x - g.w) <= 1, `row ${l.x} to ${r.x + r.w}, grid ${g.x} to ${g.x + g.w}`);
        for (const [name, tile, part_] of [['a tile', plain[0], 0.5], ['the end of a tile with a menu', withMenu, 0.8]]) {
            const was = tile.checked;
            let clicked = 0;
            const id = tile.connect('clicked', () => clicked++);
            const e = extents(tile);
            await tap([e.x + e.w * part_, e.y + e.h / 2]);
            await sleep(400);
            tile.disconnect(id);
            check(`B: a tap on ${name} in the row toggles it`, tile.checked === !was && clicked === 1 &&
                !withMenu.menu.isOpen, `checked ${was} -> ${tile.checked} clicked ${clicked}`);
        }
        check('B: and the shade stays collapsed', part().state === 'collapsed', part().state);
    });

    await step('C', async () => {
        if (!menu().isOpen)
            await pullDown();
        const collapsedHeight = menu().box.height;
        await tap(centre(part().handle));
        await settled();
        check('C: a tap on the handle expands', part().state === 'expanded' && grid().height > part().rowTiles[0].height,
            `state ${part().state}`);
        check('C: the sheet is higher expanded', menu().box.height > collapsedHeight,
            `${collapsedHeight} -> ${menu().box.height}`);
        await tap(centre(part().handle));
        await settled();
        check('C: a second tap collapses', part().state === 'collapsed', part().state);
        const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        iface.set_boolean('enable-animations', false);
        await until(() => !St.Settings.get().enable_animations, 2000);
        await tap(centre(part().handle));
        await sleep(40);
        check('C: without animations the state switches at once', part().state === 'expanded' && !part().settling,
            part().state);
        iface.reset('enable-animations');
        await until(() => St.Settings.get().enable_animations, 2000);
        part().collapse();
        await settled();
    });

    await step('D', async () => {
        if (!menu().isOpen)
            await pullDown();
        const button = withMenu;
        let clicked = 0;
        const clickedId = withMenu.connect('clicked', () => clicked++);
        await press(centre(button), 1200);
        await until(() => withMenu.menu.isOpen, 3000);
        await settled();
        check('D: a long press on a button expands the shade and opens the tile\'s menu',
            part().state === 'expanded' && withMenu.menu.isOpen, `state ${part().state} menu ${withMenu.menu.isOpen}`);
        withMenu.disconnect(clickedId);
        check('D: and does not toggle it', clicked === 0, `clicked ${clicked}`);
        await sleep(600);
        const tile = extents(withMenu);
        const sheet = extents(withMenu.menu.actor);
        check('D: the menu sits under its tile', Math.abs(sheet.y - (tile.y + tile.h)) <= 2,
            `tile bottom ${Math.round(tile.y + tile.h)} menu top ${Math.round(sheet.y)}`);
        withMenu.menu.close(false);
        await sleep(300);
        part().collapse();
        await settled();
        withMenu.menu.open(false);
        await settled();
        check('D: a menu that opens with the shade collapsed expands it first', part().state === 'expanded' &&
            withMenu.menu.isOpen, `${part().state} menu ${withMenu.menu.isOpen}`);
        part().collapse();
        await settled();
        check('D: collapsing closes the tile\'s menu', part().state === 'collapsed' && !withMenu.menu.isOpen,
            `${part().state} menu ${withMenu.menu.isOpen}`);
    });

    await step('E', async () => {
        if (!menu().isOpen)
            await pullDown();
        part().expand();
        await settled();
        await closeMenu();
        check('E: closing sets the shade back', part().expansion === 0, `expansion ${part().expansion}`);
        await pullDown();
        check('E: and it opens collapsed', part().state === 'collapsed', part().state);
    });

    await step('F', async () => {
        if (!menu().isOpen)
            await pullDown();
        await swipeOn(grid(), 300);
        check('F: a pull down on the shade expands it', part().state === 'expanded', part().state);
        await swipeOn(grid(), -250, 400, [centre(grid())[0], extents(grid()).y + extents(grid()).h * 0.7]);
        check('F: a push up collapses it, the shade stays open', part().state === 'collapsed' && menu().isOpen,
            `${part().state} open ${menu().isOpen}`);
        await swipeOn(grid(), -250, 400);
        await until(() => !menu().isOpen, 3000);
        check('F: the next push up closes it', !menu().isOpen, `open ${menu().isOpen}`);
        await pullDown();
        part().expand();
        await settled();
        await swipeOn(grid(), -300, 80, [centre(grid())[0], extents(grid()).y + extents(grid()).h * 0.8]);
        check('F: a flick up from expanded collapses and does not close', part().state === 'collapsed' && menu().isOpen,
            `${part().state} open ${menu().isOpen}`);
    });

    await step('G', async () => {
        addNotifications(20);
        await sleep(1500);
        await pullDown();
        const sv = menu()._messageList._scrollView;
        const adj = sv.vadjustment;
        check('G: the list scrolls (more notifications than room)', adj.upper > adj.page_size + 50,
            `upper ${Math.round(adj.upper)} page ${Math.round(adj.page_size)}`);
        const list = extents(sv);
        const at = f => [list.x + list.w / 2, list.y + list.h * f];
        adj.value = 0;
        await swipeOn(sv, -list.h * 0.5, 300, at(0.8));
        check('G: a push up on the collapsed shade\'s list scrolls it', adj.value > 20 && part().state === 'collapsed',
            `adj ${Math.round(adj.value)} state ${part().state}`);
        adj.value = 0;
        await sleep(200);
        await swipeOn(sv, 300, 300, at(0.2));
        check('G: a pull down on the list at its top expands', part().state === 'expanded', part().state);
        adj.value = 0;
        const expanded = extents(sv);
        info(`G: the list expanded: ${Math.round(expanded.h)} px high`);
        await swipeOn(sv, -200, 400, [expanded.x + expanded.w / 2, expanded.y + Math.min(expanded.h * 0.8, expanded.h - 4)]);
        check('G: a push up on the expanded shade\'s list collapses and does not scroll',
            part().state === 'collapsed' && adj.value === 0 && menu().isOpen,
            `state ${part().state} adj ${Math.round(adj.value)} open ${menu().isOpen}`);
    });

    await step('H', async () => {
        await closeMenu();
        // the shell's own open shade: the extension's part off for the moment
        ext().stateObj.disable();
        await pullDown();
        const shell = {mode: Main.actionMode, grab: global.stage.get_grab_actor()};
        await closeMenu();
        ext().stateObj.enable();
        await until(running, 30000);
        await sleep(500);
        await pullDown();
        const collapsed = {mode: Main.actionMode, grab: global.stage.get_grab_actor()};
        part().expand();
        await settled();
        const expanded = {mode: Main.actionMode, grab: global.stage.get_grab_actor()};
        check('H: collapsed and expanded have the action mode and the grab of the shell\'s own shade',
            collapsed.mode === shell.mode && expanded.mode === shell.mode && collapsed.grab === shell.grab &&
            expanded.grab === shell.grab, `mode ${shell.mode}/${collapsed.mode}/${expanded.mode}`);
    });

    await step('I', async () => {
        const pan = menu()._panGesture;
        ext().stateObj.disable();
        menu()._panGesture = null;
        ext().stateObj.enable();
        await until(running, 30000);
        await sleep(500);
        check('I: with menu._panGesture gone the part stays off and names the field',
            !part().active && part().missing === '_panGesture', `active ${part().active} missing ${part().missing}`);
        check('I: the grid keeps the shell\'s layout manager', grid().layout_manager === shellLayout);
        await pullDown();
        check('I: the shade still opens, with the shell\'s grid', menu().isOpen && grid().visible && !part().handle);
        const {x, y, width, height} = monitor();
        await swipe([x + width / 2, y + height * 0.4], [x + width / 2, y + 20], 300);
        await until(() => !menu().isOpen, 3000);
        check('I: and a push up closes it as the shell does', !menu().isOpen);
        ext().stateObj.disable();
        menu()._panGesture = pan;
        ext().stateObj.enable();
        await until(running, 30000);
        await sleep(500);
        check('I: with the field back the part is on again', part().active);
    });

    await step('J', async () => {
        // not the rows that end with the extension: the dots' and the outputs' (outputs.js)
        const outputs = ext().stateObj._parts[ext().stateObj._running.indexOf('outputs')]?.part?.row;
        const spans = new Map(grid().get_children().filter(c => c !== part()._pager.row && c !== outputs).map(c =>
            [c, grid().layout_manager.get_child_meta(grid(), c).column_span]));
        const listPan = part()._listPan;
        await pullDown();
        part().expand();
        await settled();
        ext().stateObj.disable();
        await sleep(300);
        check('J: disabling closes the shade', !menu().isOpen);
        check('J: the grid has the shell\'s layout manager back', grid().layout_manager === shellLayout);
        check('J: with the column spans as they were', [...spans].every(([c, s]) =>
            shellLayout.get_child_meta(grid(), c).column_span === s));
        check('J: the handle is gone, the list\'s gesture is on',
            menu()._innerBox.get_children().length === 3 && listPan.enabled);
        await pullDown();
        check('J: the shell\'s shade opens with its grid shown', menu().isOpen && grid().visible && grid().opacity === 255);
        const {x, y, width, height} = monitor();
        await swipe([x + width / 2, y + height * 0.4], [x + width / 2, y + 20], 300);
        await until(() => !menu().isOpen, 3000);
        check('J: and the shell\'s handlers close it on a push up', !menu().isOpen);
        ext().stateObj.enable();
        await until(running, 30000);
        await sleep(500);
    });

    await step('M', async () => {
        const own = addTile('test.own', QuickMenuToggle);
        own.menu.addAction('Item', () => {});
        const ownEntry = own.menu.addSettingsAction('Settings', 'gnome-wifi-panel.desktop');
        const byClass = name => grid().get_children().find(c => c.constructor.name === name);
        const dark = byClass('DarkModeToggle');
        // the Location tile's id: a machine without GeoClue has none
        const location = addTile('atoll.location');
        settings().set_strv('quick-settings-tile-order', ['test.own', 'dark-style', 'atoll.location', 'test.t0', 'test.menu']);
        await sleep(500);
        let clicks = 0;
        let ticks = 0;
        part()._tick = () => ticks++;
        for (const tile of [own, dark, location, plain[0]])
            tile.connectObject('clicked', () => clicks++, part().handle);
        // the shade open in STAGE, then a touch on ACTOR of MS: what it opened, and what the shade is after it
        const hold = async (stage, actor, ms = 1200) => {
            if (!menu().isOpen)
                await pullDown();
            if (stage === 'expanded')
                part().expand();
            else
                part().collapse();
            await settled();
            clicks = ticks = 0;
            opened();
            await press(centre(actor), ms);
            await sleep(700);
            return opened();
        };
        for (const stage of ['collapsed', 'expanded']) {
            for (const [name, actor, page] of [
                ['a tile with an entry of its own', own, 'file:wifi'],
                ['Dark Style', dark, 'background'],
                ['Location', location, 'privacy location'],
                ...stage === 'expanded' ? [['the arrow of a tile', own._menuButton, 'file:wifi']] : [],
            ]) {
                const was = own.checked;
                const got = await hold(stage, actor);
                check(`M: ${stage}, a long press on ${name} opens its page, once`, got === page, `'${got}'`);
                check('M: and closes the shade, with one tick and without a tap', !menu().isOpen && ticks === 1 &&
                    clicks === 0 && own.checked === was && !own.menu.isOpen,
                `open ${menu().isOpen} ticks ${ticks} clicks ${clicks} menu ${own.menu.isOpen}`);
            }
        }

        let got = await hold('expanded', own, 60);
        check('M: a tap expanded still toggles', got === '' && clicks === 1 && menu().isOpen, `'${got}' clicks ${clicks}`);
        got = await hold('expanded', own._menuButton, 60);
        check('M: a tap on the arrow still opens the menu', got === '' && own.menu.isOpen, `'${got}' menu ${own.menu.isOpen}`);
        own.menu.close(false);

        // a finger that rests shorter than a long press and then moves
        for (const [stage, dx, dy] of [['expanded', 0, -120], ['expanded', -120, 0], ['collapsed', 0, 120]]) {
            if (!menu().isOpen)
                await pullDown();
            part()[stage === 'expanded' ? 'expand' : 'collapse']();
            await settled();
            clicks = ticks = 0;
            opened();
            const [x, y] = centre(own);
            touchscreen().notify_touch_down(now(), 0, x, y);
            await sleep(250);
            for (let i = 1; i <= 8; i++) {
                touchscreen().notify_touch_motion(now(), 0, Math.max(2, x + dx * i / 8), Math.max(2, y + dy * i / 8));
                await sleep(16);
            }
            await sleep(900);
            touchscreen().notify_touch_up(now(), 0);
            await sleep(500);
            got = opened();
            check(`M: ${stage}, a finger that moves by ${dx},${dy} opens nothing`, got === '' && ticks === 0 && clicks === 0,
                `'${got}' ticks ${ticks} clicks ${clicks}`);
        }

        // no page: as before
        got = await hold('expanded', plain[0]);
        check('M: expanded, a long press on a tile without a page is a tap', got === '' && ticks === 0 && clicks === 1 &&
            menu().isOpen, `'${got}' ticks ${ticks} clicks ${clicks} open ${menu().isOpen}`);
        ownEntry.visible = false;
        got = await hold('collapsed', own);
        await settled();
        check('M: an entry that does not show is no page: the menu opens', got === '' && ticks === 0 && own.menu.isOpen,
            `'${got}' ticks ${ticks} menu ${own.menu.isOpen}`);
        dark.disconnectObject(part().handle);
        await closeMenu();

        // the shell's own tiles by their class, the ones this machine hides, too
        const {tileSettings} = await import(ext().dir.get_child('tilesettings.js').get_uri());
        for (const [name, page] of [['NightLightToggle', 'display night-light'], ['RotationToggle', 'display'],
            ['RfkillToggle', 'wifi'], ['DoNotDisturbToggle', 'notifications']]) {
            opened();
            tileSettings(byClass(name))?.();
            await sleep(500);
            const page_ = opened();
            check(`M: the page of ${name}`, page_ === page, `'${page_}'`);
        }
    });

    // tiles of this test away before the lock screen
    settings().set_strv('quick-settings-tile-order', ['dark-style']);
    for (const indicator of indicators.splice(0)) {
        indicator.quickSettingsItems.forEach(i => i.destroy());
        indicator.destroy();
    }
    await sleep(500);

    await step('K', async () => {
        Main.screenShield.lock(false);
        await until(() => Main.screenShield.locked && Main.sessionMode.isLocked, 10000);
        await sleep(2000);
        check('K: locked, the part on the same menu', Main.screenShield.locked && part()?.active &&
            part()._menu === menu());
        await pullDown();
        check('K: over the lock screen the shade opens collapsed', part().state === 'collapsed', part().state);
        await swipeOn(grid(), 300);
        check('K: a pull down expands it', part().state === 'expanded', part().state);
        await swipeOn(grid(), -250, 400, [centre(grid())[0], extents(grid()).y + extents(grid()).h * 0.7]);
        check('K: a push up collapses it', part().state === 'collapsed' && menu().isOpen, part().state);
        const dark = part().rowTiles.find(t => t.constructor.name === 'DarkModeToggle');
        opened();
        let clicks = 0;
        dark.connectObject('clicked', () => clicks++, part().handle);
        await press(centre(dark), 1200);
        await settled();
        check('K: a long press on a tile with a page expands as before', part().state === 'expanded' && clicks === 0,
            `${part().state} clicks ${clicks}`);
        await press(centre(dark), 1200);
        await sleep(700);
        const got = opened();
        check('K: and expanded it is a tap: no Settings over the lock screen', got === '' && clicks === 1 && menu().isOpen &&
            Main.screenShield.locked && !Main.sessionMode.allowSettings, `'${got}' clicks ${clicks} open ${menu().isOpen}`);
        await press(centre(dark), 60);
        dark.disconnectObject(part().handle);
        part().collapse();
        await settled();
        // the notifications of G make the sheet as high as the screen: a slow push from the tiles moves a sixth of it,
        // too little for the shell's closing, so a flick
        await swipeOn(part().handle, -110, 60);
        await until(() => !menu().isOpen, 3000);
        check('K: the next push up (a flick) closes it', !menu().isOpen, `box ${Math.round(menu().box.height)} px high`);
        const dialog = Main.screenShield._dialog;
        dialog._showClock?.();
        await sleep(500);
        // from the "Swipe up" hint, as lockscreen-swipe.sh's case C: G's notifications fill the list above it
        const [hx, hy] = centre(dialog._swipeUpHint);
        await swipe([hx, hy], [hx, hy - 600], 300);
        check('K: a swipe up on the lock screen brings up the prompt',
            await until(() => dialog._activePage === dialog._promptBox, 3000), `from ${Math.round(hx)},${Math.round(hy)}`);
    });
}

async function large() {
    check('L: the part runs and stays off outside the XSMALL size class', part() && !part().active,
        `active ${part()?.active}`);
    check('L: no row, no handle, the shell\'s layout manager', part().rowTiles.length === 0 && !part().handle &&
        grid().layout_manager.constructor.name === 'QuickSettingsLayout', grid().layout_manager.constructor.name);
    menu().open();
    await until(() => menu().isOpen, 3000);
    await sleep(500);
    check('L: the shade opens with the grid shown', menu().isOpen && grid().visible && grid().height > 0,
        `grid ${grid().visible} ${grid().height}`);
    await closeMenu();
}

export async function run() {
    if (started)
        return;
    started = true;
    Main.screenShield.deactivate(false);
    await until(() => !Main.screenShield.locked && Main.sessionMode.currentMode === 'atoll', 30000);
    await until(running, 30000);
    check('unlocked, shell@atoll running', !Main.screenShield.locked && running());
    if (!Main.panel._panGesture || Layout.SizeClass?.XSMALL === undefined) {
        say('SKIP', 'no size classes and no pull-down gesture: not GNOME Shell Mobile');
        Meta.exit(Meta.ExitCode.SUCCESS);
        return;
    }
    check('the shadecollapse part runs', ext().stateObj._running.includes('shadecollapse'));
    Main.overview.hide();
    await until(() => !Main.overview.visible && !Main.overview.animationInProgress, 10000);
    await sleep(1000);
    const xsmall = Main.layoutManager.size_class === Layout.SizeClass.XSMALL;
    info(`monitor ${monitor().width}x${monitor().height}, size class ${Main.layoutManager.size_class}` +
        `${xsmall ? ' (XSMALL)' : ''}, animations ${St.Settings.get().enable_animations}`);
    if (monitor().width <= 600 && !xsmall)
        check('the phone\'s monitor gives the XSMALL size class', false);
    else if (xsmall)
        await phone();
    else
        await large();

    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
