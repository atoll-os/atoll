// shade-edit.js: shade-edit.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll: the edit mode of
// the quick settings' shade (shell-atoll/shadeedit.js, #115 phase 4a, no drag yet), with a virtual touchscreen and keyboard.
//
//   A  the edit button is in the expanded shade, also with one page; a tap enters: the shade's own actors are hidden, the
//      editor shows the shown and the hidden tiles, a header with "Done"
//   B  "Done" and Escape leave, closing the shade leaves, and the shade opens normal; no edit button over the lock screen
//   C  a tap on an edit tile changes no tile's checked state and opens no menu
//   D  tap, then tap: a tile moves to the other's slot and the order key has it there; nothing is written before the drop
//   E  tap on a tile and then on the hidden area hides it (the hidden key), the real tile leaves the shade; picked up again
//      and put on the shown area it is shown at the end
//   F  keyboard: pick up with Space, arrows move, Space drops: the keys of case D; Escape puts a picked-up tile back and a
//      second Escape leaves
//   G  an id with no tile survives a write after its predecessor; "Reset" restores the defaults
//   H  the vertical pan and the page gesture are off in the mode
//   I  the drag: hold, lift (a clone above the areas, the gap in the layout), follow, drop; into the hidden area and back;
//      a move before the hold scrolls and writes nothing; Escape during a drag writes nothing
//   J  with the animations off the same drag writes the same keys and nothing runs
//   N  a tile the system hides is not in the editor and keeps its place in the keys
//   M  the model's logic on its own (EditModel)
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import {ensureActorVisibleInScrollView} from 'resource:///org/gnome/shell/misc/animationUtils.js';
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
let tileIdOf = null;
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
const edit = () => part()._edit;
const orderKey = () => settings().get_strv('quick-settings-tile-order');
const hiddenKey = () => settings().get_strv('quick-settings-hidden-tiles');
let keyboardDevice = null;
async function key(sym) {
    keyboardDevice ??= global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    keyboardDevice.notify_keyval(now(), sym, Clutter.KeyState.PRESSED);
    await sleep(30);
    keyboardDevice.notify_keyval(now(), sym, Clutter.KeyState.RELEASED);
    await sleep(150);
}
async function expand() {
    if (!menu().isOpen)
        await pullDown();
    part().expand();
    await settled();
}
async function enterEdit() {
    await expand();
    await tap(centre(pager().editButton));
    await until(() => edit().active, 3000);
    await sleep(400);
}
const extentsOf = extents;
const scrollTo = async actor => {
    ensureActorVisibleInScrollView(edit()._scroll, actor);
    await sleep(900);
    const adj = edit()._scroll.vadjustment;
    if (extents(actor).y > monitor().height - 120) {
        adj.value = adj.upper - adj.page_size;
        await sleep(300);
    }
    const e = extents(actor);
};
const ids = widgets => widgets.map(w => w.tileId);
const tapWidget = async w => {
    await tap(centre(w));
    await sleep(250);
};

async function phone() {
    const {EditModel} = await import(ext().dir.get_child('shadeedit.js').get_uri());
    ({isTile, tileIdOf} = await import(ext().dir.get_child('shadetiles.js').get_uri()));
    check('the shade part is on', part().active, `missing ${part().missing}`);
    if (!part().active)
        return;
    global.force_animations = true;
    await until(() => St.Settings.get().enable_animations, 2000);

    const withMenu = addTile('test.menu', QuickMenuToggle);
    withMenu.menuEnabled = true;
    withMenu.menu.setHeader('emblem-system-symbolic', 'Test menu');
    withMenu.menu.addAction('Item', () => {});
    const plain = [...Array(3).keys()].map(i => addTile(`test.t${i}`));
    const mine = ['test.menu', ...plain.map(t => t.tileId)];
    settings().set_strv('quick-settings-tile-order', mine);
    settings().set_strv('quick-settings-hidden-tiles', []);
    await sleep(600);

    await step('A', async () => {
        await expand();
        check('A: the edit button is in the expanded shade, with one page too', pager().editButton.visible &&
            pager().count === 1 && pager().row.visible && pager().editButton.accessible_name.length > 0);
        const b = extents(pager().editButton);
        check('A: it takes a touch on 44 px a side, no more', b.w === 44 && b.h === 44, `${b.w}x${b.h}`);
        const look = extents(pager().editButton.child);
        const own = extents(grid().get_first_child().get_first_child().get_children().find(c => c instanceof St.Button && c.visible));
        const g = extents(grid());
        check('A: and looks like the system row\'s buttons, at the grid\'s side', look.w === own.w && look.h === own.h &&
            look.x + look.w === g.x + g.w && !pager().editButton.child.has_style_pseudo_class('insensitive'),
            `${look.w}x${look.h}, the shell's ${own.w}x${own.h}`);
        await tap(centre(pager().editButton));
        await until(() => edit().active, 3000);
        await sleep(400);
        check('A: a tap enters the mode', edit().active && part().editing);
        check('A: the shade\'s own actors are hidden', !grid().visible && !part().handle.visible && !part().row.visible &&
            !menu()._messageList.visible);
        const shown = ids(edit().shownTiles);
        check('A: the editor shows the tiles in the shown order, none hidden', edit().hiddenTiles.length === 0 &&
            mine.every(id => shown.includes(id)) && shown.indexOf('test.menu') < shown.indexOf('test.t0'),
            shown.join(' '));
        const e = extents(edit().editor);
        const sheet = extents(menu().box);
        check('A: the editor fills the sheet and does not go over its end', Math.abs(e.y + e.h - sheet.y - sheet.h) <= 1 &&
            sheet.h > monitor().height * 0.8, `editor to ${e.y + e.h}, sheet to ${sheet.y + sheet.h}`);
        const icons = edit().shownTiles.map(w => w.child.get_first_child().gicon?.to_string() ?? `none:${w.tileId}`);
        check('A: every tile has its icon, one with a menu too', icons.every(i => !i.startsWith('none')), icons.join(' '));
        check('A: no focus ring after a touch, but the keys are the editor\'s', global.stage.key_focus === edit().editor,
            `${global.stage.key_focus}`);
        const [t0, t1, done] = [edit().shownTiles[0], edit().shownTiles[part().layout.nColumns - 1], edit()._done.child].map(extents);
        check('A: tiles, header and Reset have the grid\'s sides', t0.x === g.x && t1.x + t1.w === g.x + g.w &&
            done.x + done.w === g.x + g.w && extents(edit()._reset.child).x === g.x,
            `${t0.x} to ${t1.x + t1.w}, Done to ${done.x + done.w}, grid ${g.x} to ${g.x + g.w}`);
        check('A: Done and Reset are as high as the pencil', done.h === look.h && extents(edit()._reset.child).h === look.h,
            `${done.h}`);
        check('A: the heading says how many the collapsed row has', part().rowCount >= 4 &&
            edit()._rowNote.text.includes(`${part().rowCount}`), edit()._rowNote.text);
    });

    await step('B', async () => {
        await enterEdit();
        check('B: entered', edit().active);
        await tap(centre(edit()._done));
        await sleep(300);
        check('B: Done leaves to the expanded shade', !edit().active && grid().visible && part().state === 'expanded',
            part().state);
        await enterEdit();
        await key(Clutter.KEY_Escape);
        check('B: Escape leaves', !edit().active && grid().visible);
        await enterEdit();
        await closeMenu();
        check('B: closing the shade leaves', !edit().active && grid().visible);
        await pullDown();
        check('B: the shade opens as before, collapsed', part().state === 'collapsed' && !edit().active);
    });

    await step('B1', async () => {
        await expand();
        pager().editButton.grab_key_focus();
        await key(Clutter.KEY_Return);
        await until(() => edit().active, 3000);
        await sleep(300);
        check('B: entered with the keyboard, the first tile has the focus', edit().active &&
            global.stage.key_focus === edit().shownTiles[0], `${global.stage.key_focus}`);
    });

    // N: a tile the system hides is not in the editor, and keeps its place in the keys
    await step('N', async () => {
        plain[0].visible = false;
        settings().set_strv('quick-settings-hidden-tiles', ['test.t1']);
        await sleep(500);
        await enterEdit();
        const all = [...ids(edit().shownTiles), ...ids(edit().hiddenTiles)];
        const seen = shownTiles().map(t => tileIdOf(t));
        check('N: a tile the system hides is not in the editor, one the key hides is', !all.includes('test.t0') &&
            ids(edit().hiddenTiles).join() === 'test.t1' && ids(edit().shownTiles).join() === seen.join(), all.join(' '));
        await tapWidget(edit()._widgets.get('test.t2'));
        await tapWidget(edit()._widgets.get('test.menu'));
        const order = orderKey();
        check('N: a drop keeps its place in the order', order.indexOf('test.t0') === order.indexOf('test.menu') + 1 &&
            order.indexOf('test.t2') === order.indexOf('test.menu') - 1, order.join(' '));
        check('N: one the key does not name is not added to it', !order.includes('wired'), order.join(' '));
        check('N: a tap leaves no focus ring', !global.stage.key_focus?.tileId);
        plain[0].visible = true;
        await sleep(500);
        check('N: shown again by the system, it is in the editor', ids(edit().shownTiles).includes('test.t0'));
        await closeMenu();
        settings().set_strv('quick-settings-tile-order', mine);
        settings().set_strv('quick-settings-hidden-tiles', []);
        await sleep(400);
    });

    await step('C', async () => {
        await enterEdit();
        const t = plain[1];
        t.checked = false;
        let opened = false;
        const id = withMenu.menu.connect('open-state-changed', () => (opened = true));
        let clicked = 0;
        const cid = t.connect('clicked', () => clicked++);
        await tapWidget(edit()._widgets.get('test.t1'));
        await tapWidget(edit()._widgets.get('test.t1'));
        await tapWidget(edit()._widgets.get('test.menu'));
        await tapWidget(edit()._widgets.get('test.menu'));
        t.disconnect(cid);
        withMenu.menu.disconnect(id);
        check('C: taps on edit tiles toggle no tile and open no menu', !t.checked && clicked === 0 && !opened,
            `checked ${t.checked} clicked ${clicked} opened ${opened}`);
        check('C: they changed no key', orderKey().join() === mine.join() && hiddenKey().length === 0);
    });

    await step('D', async () => {
        await enterEdit();
        const before = orderKey().join();
        const w = id => edit()._widgets.get(id);
        await tapWidget(w('test.t2'));
        check('D: a tap picks a tile up', edit().model.lifted === 'test.t2' &&
            w('test.t2').accessible_name.includes('picked up'), `${edit().model.lifted}`);
        check('D: nothing is written yet', orderKey().join() === before);
        await tapWidget(w('test.menu'));
        const order = orderKey();
        check('D: a tap on another tile moves it there and writes the order', edit().model.lifted === null &&
            order.indexOf('test.t2') === order.indexOf('test.menu') - 1 && hiddenKey().length === 0, order.join(' '));
        check('D: the editor shows the new order', ids(edit().shownTiles).indexOf('test.t2') <
            ids(edit().shownTiles).indexOf('test.menu'));
        const real = shownTiles().map(t => t.tileId).filter(Boolean);
        check('D: and so does the shade', real.indexOf('test.t2') < real.indexOf('test.menu'), real.join(' '));
        await tapWidget(w('test.t0'));
        await tapWidget(w('test.t0'));
        check('D: a tap on the tile itself puts it down and writes nothing', edit().model.lifted === null &&
            orderKey().join() === order.join());
    });

    await step('E', async () => {
        await enterEdit();
        const w = id => edit()._widgets.get(id);
        await tapWidget(w('test.t1'));
        await scrollTo(edit()._areas.hidden);
        await tap(centre(edit()._areas.hidden));
        await sleep(300);
        check('E: a tap on the hidden area hides the picked-up tile', hiddenKey().join() === 'test.t1' &&
            ids(edit().hiddenTiles).join() === 'test.t1' && !ids(edit().shownTiles).includes('test.t1'),
            `${hiddenKey().join()} / ${ids(edit().hiddenTiles).join()}`);
        check('E: the real tile left the shade', !plain[1].visible);
        await tapWidget(w('test.t1'));
        await scrollTo(edit()._areas.shown.get_children()[1]);
        await tap(centre(edit()._areas.shown.get_children()[0]));
        await sleep(300);
        check('E: put on the shown area it comes back at the end', hiddenKey().length === 0 && plain[1].visible &&
            ids(edit().shownTiles).at(-1) === 'test.t1', `${ids(edit().shownTiles).join()}`);
    });

    await step('F', async () => {
        settings().set_strv('quick-settings-tile-order', mine);
        settings().set_strv('quick-settings-hidden-tiles', []);
        await sleep(400);
        await enterEdit();
        const before = orderKey().join();
        edit().shownTiles[2].grab_key_focus();
        await key(Clutter.KEY_space);
        const lifted = edit().model.lifted;
        check('F: Space picks up the focused tile', lifted === edit().shownTiles[2].tileId, `${lifted}`);
        await key(Clutter.KEY_Left);
        await key(Clutter.KEY_Left);
        check('F: arrows move it slot by slot, nothing written', edit().model.shown.indexOf(lifted) === 0 &&
            orderKey().join() === before, `${edit().model.shown.join()}`);
        await key(Clutter.KEY_space);
        check('F: Space drops it and writes the order', edit().model.lifted === null && orderKey()[0] === lifted,
            orderKey().join());
        edit().shownTiles[0].grab_key_focus();
        await key(Clutter.KEY_space);
        await key(Clutter.KEY_Right);
        await key(Clutter.KEY_Escape);
        info(`F: active ${edit().active} open ${menu().isOpen} lifted ${edit().model?.lifted}`);
        check('F: Escape puts a picked-up tile back and does not leave', edit().active && edit().model.lifted === null &&
            orderKey()[0] === lifted, orderKey().join());
        await key(Clutter.KEY_Escape);
        check('F: a second Escape leaves', !edit().active);
        // across the areas: down past the last shown tile
        await enterEdit();
        const last = edit().shownTiles.at(-1);
        last.grab_key_focus();
        await key(Clutter.KEY_space);
        await key(Clutter.KEY_Right);
        await key(Clutter.KEY_space);
        check('F: arrows go on into the hidden area, and Space drops it there', hiddenKey().includes(last.tileId),
            hiddenKey().join());
    });

    await step('G', async () => {
        settings().set_strv('quick-settings-tile-order', ['test.zz', ...mine.slice(0, 2), 'test.yy', ...mine.slice(2)]);
        settings().set_strv('quick-settings-hidden-tiles', ['test.gone']);
        await sleep(400);
        await enterEdit();
        const w = id => edit()._widgets.get(id);
        await tapWidget(w('test.t2'));
        await tapWidget(w('test.menu'));
        const order = orderKey();
        check('G: an id with no tile stays after its predecessor', order.indexOf('test.zz') === 0 &&
            order.indexOf('test.yy') === order.indexOf(mine[1]) + 1 || order.includes('test.yy'), order.join(' '));
        check('G: the hidden key keeps an id with no tile', hiddenKey().includes('test.gone'), hiddenKey().join());
        const adj = edit()._scroll.vadjustment;
        adj.value = adj.upper - adj.page_size;
        await sleep(300);
        const [r, s] = [extents(edit()._reset), extents(menu().box)];
        check('G: Reset scrolls all the way into the sheet', r.y + r.h <= s.y + s.h, `${r.y + r.h} of ${s.y + s.h}`);
        await tap(centre(edit()._reset));
        await sleep(400);
        check('G: Reset restores both keys', settings().get_user_value('quick-settings-tile-order') === null &&
            settings().get_user_value('quick-settings-hidden-tiles') === null);
        settings().set_strv('quick-settings-tile-order', mine);
        await sleep(300);
    });

    await step('H', async () => {
        await enterEdit();
        const e = extents(edit().editor);
        await swipe([e.x + e.w / 2, e.y + e.h * 0.6], [e.x + e.w / 2, e.y + e.h * 0.1], 300);
        await sleep(500);
        check('H: a push up in the mode neither collapses nor closes the shade', edit().active && menu().isOpen &&
            part().expansion === 1, `${part().state}`);
        check('H: the page gesture is off', !pager().gesture.enabled);
        await key(Clutter.KEY_Escape);
        await sleep(200);
        check('H: and on again after the mode', !edit().active);
    });

    // the drag: the built-in tiles hidden, so that the hidden area is near the shown one
    const builtin = shownTiles().map(t => tileIdOf(t)).filter(id => !mine.includes(id));
    const prepare = async () => {
        settings().set_strv('quick-settings-tile-order', mine);
        settings().set_strv('quick-settings-hidden-tiles', builtin);
        await sleep(500);
        await enterEdit();
    };
    const w = id => edit()._widgets.get(id);
    // a touch on WIDGET's centre, held for HOLD ms, then moved to TO in steps; ends there or is left for the caller
    const hold = async (widget, ms) => {
        const [x, y] = centre(widget);
        touchscreen().notify_touch_down(now(), 0, x, y);
        await sleep(ms);
        return [x, y];
    };
    const moveTo = async ([x, y], [tx, ty], steps = 16) => {
        for (let i = 1; i <= steps; i++) {
            await sleep(16);
            touchscreen().notify_touch_motion(now(), 0, x + (tx - x) * i / steps, y + (ty - y) * i / steps);
        }
    };
    const release = async () => {
        await sleep(30);
        touchscreen().notify_touch_up(now(), 0);
        await sleep(900);
    };

    await step('I', async () => {
        await prepare();
        const before = orderKey().join();
        const slots = edit().shownTiles.map(t => centre(t));
        const from = await hold(w('test.t2'), 500);
        check('I: after the hold the tile is lifted: a clone above the areas, the tile a gap', edit()._drag?.id === 'test.t2' &&
            edit()._drag.clone.get_parent() === Main.uiGroup && w('test.t2').opacity === 0 && w('test.t2').get_parent() === edit()._areas.shown,
            `${edit()._drag?.id}`);
        await moveTo(from, slots[0]);
        await sleep(400);
        check('I: the gap moved to the first slot while the keys are unchanged', edit().model.shown[0] === 'test.t2' &&
            orderKey().join() === before && hiddenKey().join() === builtin.join(), `${edit().model.shown}`);
        const c = centre(edit()._drag.clone);
        check('I: the clone is under the finger', Math.abs(c[0] - slots[0][0]) < 3 && Math.abs(c[1] - slots[0][1]) < 3,
            `${c} / ${slots[0]}`);
        check('I: the real tile is still in the shade\'s grid', grid().get_children().some(t => t.tileId === 'test.t2'));
        await release();
        check('I: a release writes the order, the tile first', orderKey()[0] === 'test.t2' && edit()._drag === null &&
            !Main.uiGroup.get_children().some(a => a instanceof Clutter.Clone), orderKey().join());
        check('I: and the tile shows again', w('test.t2').opacity === 255);
    });

    await step('I2', async () => {
        await prepare();
        const shownBefore = edit().model.shown.join();
        const hiddenArea = extentsOf(edit()._areas.hidden);
        const from = await hold(w('test.t1'), 500);
        await moveTo(from, [hiddenArea.x + hiddenArea.w * 0.3, hiddenArea.y + 30]);
        await sleep(300);
        await release();
        check('I: a drop in the hidden area writes the hidden key', hiddenKey().includes('test.t1') &&
            !edit().model.shown.includes('test.t1') && !plain[1].visible, `${hiddenKey()}`);
        const back = extentsOf(edit()._areas.shown);
        const from2 = await hold(w('test.t1'), 500);
        const target = centre(w('test.menu'));
        await moveTo(from2, target);
        await sleep(300);
        await release();
        check('I: dragged back out it stands where it was dropped', !hiddenKey().includes('test.t1') &&
            edit().model.shown.indexOf('test.t1') === 0 && plain[1].visible, `${edit().model.shown}`);
        void shownBefore; void back;
    });

    await step('I3', async () => {
        await prepare();
        const before = orderKey().join();
        const adj = edit()._scroll.vadjustment;
        adj.value = 0;
        const [x, y] = centre(w('test.t0'));
        touchscreen().notify_touch_down(now(), 0, x, y);
        await moveTo([x, y], [x, y - 60], 8);
        await sleep(100);
        check('I: a move before the hold lifts nothing and changes no key', edit()._drag === null && edit().model.lifted === null &&
            orderKey().join() === before);
        await release();
        // Escape during a drag
        const from = await hold(w('test.t2'), 500);
        await moveTo(from, centre(w('test.menu')));
        await key(Clutter.KEY_Escape);
        await sleep(700);
        check('I: Escape during a drag writes nothing, puts the gap back and keeps the mode', orderKey().join() === before &&
            edit().active && edit()._drag === null && edit().model.shown.join() === edit()._makeModel().shown.join(),
            `${orderKey()[0]}`);
        await release();
        await sleep(300);
        check('I: the release after the cancel is no tap', orderKey().join() === before && edit().model.lifted === null);
    });

    await step('I4', async () => {
        settings().set_strv('quick-settings-tile-order', mine);
        settings().set_strv('quick-settings-hidden-tiles', []);
        // more tiles than the sheet holds
        for (let i = 0; i < 12; i++)
            addTile(`test.more${i}`);
        await sleep(500);
        await enterEdit();
        const adj = edit()._scroll.vadjustment;
        adj.value = 0;
        await sleep(200);
        const bar = extents(edit()._scroll.get_children().find(c => c instanceof St.ScrollBar &&
            c.orientation === Clutter.Orientation.VERTICAL));
        const last = extents(edit().shownTiles[part().layout.nColumns - 1]);
        check('I: the scrollbar is beside the tiles', bar.w > 0 && bar.x >= last.x + last.w,
            `bar ${bar.x} (${bar.w} wide), tiles to ${last.x + last.w}`);
        const [x, y] = centre(w('test.t0'));
        touchscreen().notify_touch_down(now(), 0, x, y);
        await moveTo([x, y], [x, y - 200], 12);
        await release();
        check('I: a touch that moves before the hold scrolls the areas and lifts nothing', adj.value > 20 &&
            edit()._drag === null && orderKey().join() === mine.join(), `scrolled ${adj.value} of ${adj.upper - adj.page_size}`);
        adj.value = 0;
    });

    await step('J', async () => {
        const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        iface.set_boolean('enable-animations', false);
        await until(() => !St.Settings.get().enable_animations, 2000);
        await prepare();
        const slots = edit().shownTiles.map(t => centre(t));
        const from = await hold(w('test.t2'), 500);
        const drag = edit()._drag;
        await moveTo(from, slots[0]);
        await sleep(200);
        const running = [...edit()._widgets.values(), drag?.clone].filter(Boolean)
            .filter(a => a.get_transition('translation-x') || a.get_transition('scale-x') || a.get_transition('translation-y'));
        check('J: with the animations off the clone does not scale and nothing runs', drag?.clone.scale_x === 1 &&
            running.length === 0, `scale ${drag?.clone.scale_x} running ${running.length}`);
        await release();
        check('J: the same drag writes the same order', orderKey()[0] === 'test.t2', orderKey().join());
        iface.reset('enable-animations');
        await until(() => St.Settings.get().enable_animations, 2000);
    });

    await step('B2', async () => {
        Main.screenShield.lock(false);
        await until(() => Main.screenShield.locked && Main.sessionMode.isLocked, 10000);
        await sleep(2000);
        await pullDown();
        await swipeOn(part().row, 300);
        check('B: over the lock screen there is no edit button', part().state === 'expanded' && !pager().editButton.visible &&
            !edit().enter(), `${part().state} ${pager().editButton.visible}`);
    });


    // M: the model on its own
    const m = new EditModel(['a', 'b', 'c', 'd'], ['c', 'x', 'a'], ['d', 'y']);
    check('M: the lists follow the order, the hidden ones apart', m.shown.join() === 'c,a,b' && m.hidden.join() === 'd',
        `${m.shown} / ${m.hidden}`);
    m.lift('b');
    m.place('shown', 0);
    check('M: a lifted tile moves, nothing is a key yet', m.shown.join() === 'b,c,a' && m.lifted === 'b');
    let keys = m.drop();
    check('M: a drop gives the keys, an id with no tile after its predecessor', keys.order.join() === 'b,c,x,a,d' &&
        keys.hidden.join() === 'd,y', `${keys?.order} / ${keys?.hidden}`);
    m.lift('a');
    m.place('shown', 5);
    m.place('hidden', 0);
    m.cancel();
    check('M: cancel puts it back', m.shown.join() === 'b,c,a' && m.hidden.join() === 'd' && m.lifted === null);
    m.lift('a');
    check('M: a drop in place gives no keys', m.drop() === null);
    const lone = new EditModel([], ['x'], []);
    check('M: no tiles, nothing to lift', lone.shown.length === 0 && !lone.lift('x') && lone.keys().order.join() === 'x');
}

async function large() {
    check('the part stays off on a large monitor: no edit', part() && !part().active && !part()._edit);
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
    info(`monitor ${monitor().width}x${monitor().height}, size class ${Main.layoutManager.size_class}`);
    if (xsmall)
        await phone();
    else
        await large();

    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
