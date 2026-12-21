// shade-collapse.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll: the quick settings' shade in
// two stages (shell-atoll/shadecollapse.js), with a virtual touchscreen of this shell's own.
//
// At the phone's size (the XSMALL size class):
//   A  the shape check passes; the shade opens collapsed, from a short pull and from a long one
//   B  the row holds the first tiles of the shown order, as many as the formula gives; a button follows its tile's
//      checked state and a tap on it toggles the tile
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
//   K  over the lock screen: the same stages; after closing the shade a swipe up brings up the unlock prompt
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
const settled = () => sleep(100).then(() => until(() => !part()._timeline && [0, 1].includes(part()._expansion), 3000))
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
    await until(() => !part()._timeline && !menu().box.get_transition('translation-y'), 3000);
    await sleep(300);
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
    const {rowCount} = await import(ext().dir.get_child('shadecollapse.js').get_uri());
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
            grid().height === 0 && grid().opacity === 0 && part().row.visible && part().handle.visible, `state ${part().state}`);
        await closeMenu();
        await pullDown(true);
        check('A: a long pull ends collapsed too', part().state === 'collapsed', `state ${part().state}`);
    });

    await step('B', async () => {
        if (!menu().isOpen)
            await pullDown();
        const row = part().row;
        const buttons = row.get_children();
        const size = buttons[0]?.allocation.get_height();
        const expected = rowCount(extents(row).w, size);
        info(`B: row ${Math.round(extents(row).w)} px wide, buttons ${size} px, ${buttons.length} of them`);
        check('B: the row holds as many buttons as the formula gives', buttons.length === expected &&
            expected >= 4 && expected <= 8, `${buttons.length}, formula ${expected}`);
        const tileHeight = withMenu.get_preferred_height(-1)[1];
        check('B: a button is as high as a tile and square', Math.abs(size - tileHeight) <= 1 &&
            Math.abs(buttons[0].allocation.get_width() - size) <= 1, `button ${size}, tile ${tileHeight}`);
        const first = shownTiles().slice(0, expected);
        check('B: the row stands in for the first tiles of the shown order',
            part().rowTiles.length === first.length && part().rowTiles.every((t, i) => t === first[i]),
            part().rowTiles.map(t => t.tileId ?? t.constructor.name).join(' '));
        // a QuickMenuToggle has its icon in icon-name alone, gicon stays null: the button showed none
        const icons = () => part().row.get_children().map(b => b.child.gicon?.to_string() ?? 'none');
        check('B: every button has its tile\'s icon, a tile with a menu too', part().rowTiles.includes(withMenu) &&
            icons().every(i => i.includes('emblem-system-symbolic')), icons().join(' '));
        withMenu.icon_name = 'starred-symbolic';
        const changed = icons()[part().rowTiles.indexOf(withMenu)];
        withMenu.icon_name = 'emblem-system-symbolic';
        check('B: and follows it as it changes', changed.includes('starred-symbolic'), changed);
        const g = extents(grid());
        const [l, r] = [extents(buttons[0]), extents(buttons.at(-1))];
        check('B: the row has the margins of the grid and goes from side to side', g.x > 0 && Math.abs(l.x - g.x) <= 1 &&
            Math.abs(r.x + r.w - g.x - g.w) <= 1, `row ${l.x} to ${r.x + r.w}, grid ${g.x} to ${g.x + g.w}`);
        const t0 = plain[0];
        const button = buttons[part().rowTiles.indexOf(t0)];
        t0.checked = true;
        await sleep(100);
        check('B: a button follows its tile\'s checked state', button.checked === true);
        let clicked = 0;
        const id = t0.connect('clicked', () => clicked++);
        await tap(centre(button));
        await sleep(400);
        t0.disconnect(id);
        check('B: a tap on the button toggles the tile', t0.checked === false && clicked === 1 && button.checked === false,
            `checked ${t0.checked} clicked ${clicked}`);
        check('B: and the shade stays collapsed', part().state === 'collapsed', part().state);
    });

    await step('C', async () => {
        if (!menu().isOpen)
            await pullDown();
        const collapsedHeight = menu().box.height;
        await tap(centre(part().handle));
        await settled();
        check('C: a tap on the handle expands', part().state === 'expanded' && grid().height > 0 && grid().opacity === 255 && !part().row.visible,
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
        check('C: without animations the state switches at once', part().state === 'expanded' && !part()._timeline,
            part().state);
        iface.reset('enable-animations');
        await until(() => St.Settings.get().enable_animations, 2000);
        part().collapse();
        await settled();
    });

    await step('D', async () => {
        if (!menu().isOpen)
            await pullDown();
        const button = part().row.get_children()[part().rowTiles.indexOf(withMenu)];
        await press(centre(button), 1200);
        await until(() => withMenu.menu.isOpen, 3000);
        await settled();
        check('D: a long press on a button expands the shade and opens the tile\'s menu',
            part().state === 'expanded' && withMenu.menu.isOpen, `state ${part().state} menu ${withMenu.menu.isOpen}`);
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
        await swipeOn(part().row, 300);
        check('F: a pull down on the shade expands it', part().state === 'expanded', part().state);
        await swipeOn(grid(), -250, 400, [centre(grid())[0], extents(grid()).y + extents(grid()).h * 0.7]);
        check('F: a push up collapses it, the shade stays open', part().state === 'collapsed' && menu().isOpen,
            `${part().state} open ${menu().isOpen}`);
        await swipeOn(part().row, -250, 400);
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
        check('I: the shade still opens, with the shell\'s grid', menu().isOpen && grid().visible && !part().row);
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
        const spans = new Map(grid().get_children().filter(c => c !== part()._pager.row).map(c =>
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
        check('J: the row and the handle are gone, the list\'s gesture is on',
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

    // tiles of this test away before the lock screen
    settings().reset('quick-settings-tile-order');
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
        await swipeOn(part().row, 300);
        check('K: a pull down expands it', part().state === 'expanded', part().state);
        await swipeOn(grid(), -250, 400, [centre(grid())[0], extents(grid()).y + extents(grid()).h * 0.7]);
        check('K: a push up collapses it', part().state === 'collapsed' && menu().isOpen, part().state);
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
    check('L: no row, no handle, the shell\'s layout manager', !part().row && !part().handle &&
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
