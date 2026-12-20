// shade-pages.js: shade-pages.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll: the expanded
// shade's tiles in pages (shell-atoll/shadepages.js, in shadecollapse.js's layout), with a virtual touchscreen.
//
//   A  as many tiles as a page holds: one page, no dots; one more: two pages and dots
//   B  the pager is as high on the second page, which holds fewer tiles, as on the first
//   C  the order runs across the pages: the page of a tile follows its place in the order; the tiles of the other page
//      are beside the grid, not on it
//   D  a menu opens from a tile on the second page, over the grid
//   E  a sideways swipe on the tiles changes the page; a vertical one on the same tiles still collapses the shade
//   F  a tap on a dot changes the page; the dots follow a swipe
//   G  keyboard focus moving onto a tile of the other page brings that page into view
//   H  closing the shade and opening it again shows the first page
//   I  in landscape: two rows to a page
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


const pager = () => part()._pager;
const layout = () => part()._layout;
const perPage = () => layout().rowsPerPage * layout().nColumns;
const dotButtons = () => pager().dots.get_children();
async function expand() {
    if (!menu().isOpen)
        await pullDown();
    part().expand();
    await settled();
}
async function toPage(page) {
    pager().goTo(page);
    await until(() => pager().pos === page, 3000);
    await sleep(300);
}

async function phone() {
    ({isTile} = await import(ext().dir.get_child('shadetiles.js').get_uri()));
    check('the shade part is on', part().active, `missing ${part().missing}`);
    if (!part().active)
        return;
    global.force_animations = true;
    await until(() => St.Settings.get().enable_animations, 2000);
    const rows = Main.layoutManager.primaryMonitor.width > Main.layoutManager.primaryMonitor.height ? 2 : 4;
    check('the layout asks for ' + rows + ' rows to a page', layout().rowsPerPage === rows, `${layout().rowsPerPage}`);

    // fill the first page exactly, then add one with a menu and two more: the order puts the menu's tile on page two
    // the grid's style gives the columns once the shade has been shown
    await expand();
    await closeMenu();
    const have = shownTiles().length;
    const fill = [];
    for (let i = have; i < perPage(); i++)
        fill.push(addTile(`test.f${i}`));
    await sleep(500);

    await step('A', async () => {
        await expand();
        check('A: a full page is one page and no dots', pager().count === 1 && !pager().dots.visible &&
            !pager().gesture.enabled, `pages ${pager().count} dots ${pager().dots.visible}`);
        await closeMenu();
    });

    const withMenu = addTile('test.menu', QuickMenuToggle);
    withMenu.menuEnabled = true;
    withMenu.menu.setHeader('emblem-system-symbolic', 'Test menu');
    for (let i = 0; i < 3; i++)
        withMenu.menu.addAction(`Item ${i}`, () => {});
    const extra = [addTile('test.x1'), addTile('test.x2')];
    await sleep(500);
    const order = shownTiles().map(t => t.tileId ?? t.constructor.name);
    info(`${shownTiles().length} tiles (${order.join(' ')}), ${perPage()} to a page`);

    await step('A2', async () => {
        await expand();
        check('A: one tile more are two pages, dots and the sideways gesture', pager().count === 2 && pager().dots.visible &&
            pager().gesture.enabled && dotButtons().length === 2, `pages ${pager().count}`);
        check('A: the dots show the first page', pager().dots._currentPosition === 0 || pager().pos === 0);
    });

    await step('B', async () => {
        await expand();
        const first = grid().height;
        await toPage(1);
        check('B: the pager is as high on the second page', grid().height === first, `${first} -> ${grid().height}`);
        await toPage(0);
    });

    await step('C', async () => {
        await expand();
        const shown = shownTiles();
        const firstOfTwo = shown[perPage()];
        const g = extents(grid());
        check('C: the tile after a full page is on page two', layout().pageOf(grid(), firstOfTwo) === 1 &&
            layout().pageOf(grid(), shown[perPage() - 1]) === 0);
        check('C: the first page is on the grid, the second beside it', extents(shown[0]).x >= g.x - 1 &&
            extents(shown[0]).x < g.x + g.w && extents(firstOfTwo).x >= g.x + g.w - 1,
            `${extents(shown[0]).x} / ${extents(firstOfTwo).x} / grid ${g.x} ${g.w}`);
        await toPage(1);
        check('C: on page two it is the other way round', extents(firstOfTwo).x >= g.x - 1 &&
            extents(firstOfTwo).x < g.x + g.w && extents(shown[0]).x + extents(shown[0]).w <= g.x + 1,
            `${extents(shown[0]).x} / ${extents(firstOfTwo).x}`);
        await toPage(0);
    });

    await step('D', async () => {
        await expand();
        await toPage(1);
        withMenu.menu.open(true);
        await sleep(600);
        const g = extents(grid());
        const m = extents(withMenu.menu.actor);
        const sheet = extents(menu().box);
        check('D: a menu opens from a tile on the second page, over the grid', withMenu.menu.isOpen &&
            withMenu.menu.actor.visible && m.x >= sheet.x - 1 && m.x + m.w <= sheet.x + sheet.w + 1 &&
            m.y >= g.y && m.y + m.h <= g.y + g.h + 1 && part().state === 'expanded' && pager().pos === 1,
            `menu ${m.x},${m.y},${m.w}x${m.h} grid ${g.x},${g.y},${g.w}x${g.h}`);
        withMenu.menu.close(false);
        await toPage(0);
    });

    await step('E', async () => {
        await expand();
        const g = extents(grid());
        const y = g.y + 40;
        await swipe([g.x + g.w * 0.85, y], [g.x + g.w * 0.15, y], 300);
        await sleep(100);
        await until(() => pager().pos === 1 && !pager()._stop, 3000);
        await sleep(300);
        check('E: a sideways swipe on the tiles goes to the second page', pager().pos === 1 && part().state === 'expanded',
            `pos ${pager().pos} ${part().state}`);
        await swipe([g.x + g.w * 0.15, y], [g.x + g.w * 0.85, y], 300);
        await until(() => pager().pos === 0 && !pager()._stop, 3000);
        await sleep(300);
        check('E: and back with a swipe the other way', pager().pos === 0, `pos ${pager().pos}`);
        // a slow, short one stays
        await swipe([g.x + g.w * 0.55, y], [g.x + g.w * 0.45, y], 600);
        await until(() => pager().pos === 0 && !pager()._stop, 3000);
        await sleep(300);
        check('E: a short slow swipe settles back on the page', pager().pos === 0, `pos ${pager().pos}`);
        const up = g.y + g.h - 30;
        await swipe([g.x + g.w / 2, up], [g.x + g.w / 2, g.y - 20], 300);
        await settled();
        check('E: a swipe up on the same tiles still collapses the shade', part().state === 'collapsed' && pager().pos === 0,
            `${part().state} pos ${pager().pos}`);
    });

    await step('F', async () => {
        await expand();
        await tap(centre(dotButtons()[1]));
        await until(() => pager().pos === 1, 3000);
        await sleep(300);
        check('F: a tap on the second dot goes to the second page', pager().pos === 1, `pos ${pager().pos}`);
        await tap(centre(dotButtons()[0]));
        await until(() => pager().pos === 0, 3000);
        await sleep(300);
        check('F: and on the first dot back', pager().pos === 0, `pos ${pager().pos}`);
    });

    await step('G', async () => {
        await expand();
        const target = shownTiles()[perPage() + 1];
        target.grab_key_focus();
        await until(() => pager().pos === 1, 3000);
        await sleep(300);
        check('G: focus on a tile of the second page brings it into view', pager().pos === 1 &&
            layout().pageOf(grid(), target) === 1, `pos ${pager().pos}`);
        shownTiles()[0].grab_key_focus();
        await until(() => pager().pos === 0, 3000);
        check('G: and focus back on the first brings the first back', pager().pos === 0, `pos ${pager().pos}`);
    });

    await step('H', async () => {
        await expand();
        await toPage(1);
        await closeMenu();
        await pullDown();
        check('H: the shade opens on the first page', pager().pos === 0 && layout().pagePos === 0, `pos ${pager().pos}`);
    });

    void fill; void extra;
}

async function landscape() {
    ({isTile} = await import(ext().dir.get_child('shadetiles.js').get_uri()));
    check('I: the part is on at 780x360', part().active, `missing ${part().missing}`);
    if (!part().active)
        return;
    check('I: two rows to a page', layout().rowsPerPage === 2, `${layout().rowsPerPage}`);
    await pullDown();
    await closeMenu();
    const per = layout().rowsPerPage * layout().nColumns;
    for (let i = shownTiles().length; i < per + 3; i++)
        addTile(`test.l${i}`);
    await sleep(600);
    await pullDown();
    const desc = layout().plan(grid()).blocks.map(b => b.pages ? b.pages.map(pg => pg.map(r => r.length)) : b.dots ? 'dots' :
        b.row.map(c => `${c.constructor.name}/${layout().span(grid(), c)}`));
    info('I: ' + shownTiles().length + ' tiles ' + JSON.stringify(desc));
    // the system row shares its row with two tiles, which stay where they are: those rows are not paged
    check('I: more than two rows of tiles are two pages', pager().count === 2, `${pager().count} (${per} to a page)`);
}

async function large() {
    check('the part stays off on a large monitor and has no pager', part() && !part().active && !part()._pager);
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
    Main.overview.hide();
    await until(() => !Main.overview.visible && !Main.overview.animationInProgress, 10000);
    await sleep(1000);
    const xsmall = Main.layoutManager.size_class === Layout.SizeClass.XSMALL;
    const m = monitor();
    info(`monitor ${m.width}x${m.height}, size class ${Main.layoutManager.size_class}`);
    if (!xsmall)
        await large();
    else if (m.width > m.height)
        await landscape();
    else
        await phone();

    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
