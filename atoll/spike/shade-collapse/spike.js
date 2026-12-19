// Throw-away spike for #115, phase 2 (atoll/docs/plans/shade-collapse.md). Not a test: it prints what it measures as
// TEST lines, so headless-shell.sh's shell_report shows them. Run by spike.sh.
//
//   F   which private fields of QuickSettingsMenu exist
//   Q1  block the four handlers of menu._panGesture, connect own ones, give them back
//   Q2  swap menu._grid's layout manager live and back: column-span, the overlay placeholder, an open menu
//   Q3  the notification list's pan gesture through get_actions(), disabled and enabled again
//   Q4  a long touch press on a toggle: popup-menu?; the volume slider's output menu
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import * as QuickSettings from 'resource:///org/gnome/shell/ui/quickSettings.js';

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
        await sleep(100);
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
async function hold(at, ms) {
    touchscreen().notify_touch_down(now(), 0, ...at);
    await sleep(ms);
    touchscreen().notify_touch_up(now(), 0);
}

const qs = () => Main.panel.statusArea.quickSettings;
const menu = () => qs().menu;
const centre = actor => {
    const e = actor.get_transformed_extents();
    return [e.get_x() + e.get_width() / 2, e.get_y() + e.get_height() / 2];
};
const ext = actor => {
    const e = actor.get_transformed_extents();
    return {x: Math.round(e.get_x()), y: Math.round(e.get_y()), w: Math.round(e.get_width()),
        h: Math.round(e.get_height())};
};

async function pullDown() {
    const {x, y, width, height} = Main.layoutManager.primaryMonitor;
    await swipe([x + width / 2, y + 5], [x + width / 2, y + height * 0.5], 300);
    await until(() => menu().isOpen, 3000);
    await sleep(600);
}
async function closeMenu() {
    menu().close({animate: false});
    await until(() => !menu().isOpen, 3000);
    await sleep(400);
}

// F: the private fields the plan names, and the ones it does not
function fields() {
    const m = menu();
    const have = {
        '_grid': m._grid,
        '_innerBox': m._innerBox,
        '_messageList': m._messageList,
        '_panGesture': m._panGesture,
        '_overlay': m._overlay,
        '_boxPointer': m._boxPointer,
        '_panelBox': m._panelBox,
        '_messageList._scrollView': m._messageList?._scrollView,
        '_grid.layout_manager._overlay (the placeholder)': m._grid?.layout_manager?._overlay,
    };
    for (const [name, v] of Object.entries(have))
        check(`F: menu.${name} exists`, v !== undefined && v !== null, v ? `${v.constructor.name}` : 'missing');
    const lm = m._grid.layout_manager;
    info('F: grid layout', lm.constructor.name, `$gtype ${lm.constructor.$gtype?.name}`,
        `n-columns ${lm.nColumns} row-spacing ${lm.row_spacing} column-spacing ${lm.column_spacing}`);
    info('F: placeholder === menu._overlay?', lm._overlay === m._overlay,
        `placeholder parent ${lm._overlay.get_parent() === m._grid ? '_grid' : '?'}`,
        `menu._overlay parent ${m._overlay.get_parent() === m.actor ? 'menu.actor' : '?'}`);
    info('F: _innerBox children', m._innerBox.get_children().map(c => c === m._panelBox ? '_panelBox'
        : c === m._grid ? '_grid' : c === m._messageList ? '_messageList' : c.constructor.name).join(','));
    info('F: QuickSettingsLayout exported?', 'QuickSettingsLayout' in QuickSettings,
        'reachable as menu._grid.layout_manager.constructor:', typeof lm.constructor === 'function');
}

// Q1: the sheet's pan gesture, its handlers blocked and own ones connected, then given back
function findHandler(instance, signal) {
    // GJS's override takes the signal by name
    return GObject.signal_handler_find(instance, {signalId: signal});
}
async function q1() {
    const g = menu()._panGesture;
    const signals = ['recognize', 'pan-update', 'end', 'cancel'];
    const ids = Object.fromEntries(signals.map(s => [s, findHandler(g, s)]));
    info('Q1: shell handler ids', JSON.stringify(ids));
    check('Q1: signal_handler_find finds all four handlers', signals.every(s => ids[s] > 0), JSON.stringify(ids));

    // baseline: a push up on the open sheet closes it
    const {x, y, width, height} = Main.layoutManager.primaryMonitor;
    const push = () => swipe([x + width / 2, y + height * 0.5], [x + width / 2, y + 20], 300);
    await pullDown();
    const [, hitY] = [0, y + height * 0.5];
    const hit = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x + width / 2, hitY);
    info('Q1: the push starts on', hit?.constructor.name, hit?.style_class ?? '', `box ${JSON.stringify(ext(menu().box))}`);
    check('Q1 baseline: open before the push', menu().isOpen);
    await push();
    await until(() => !menu().isOpen, 3000);
    check('Q1 baseline: the shell\'s handlers close the sheet on a push up', !menu().isOpen);
    await closeMenu();

    // blocked, own handlers
    for (const s of signals)
        GObject.signal_handler_block(g, ids[s]);
    const seen = {recognize: 0, 'pan-update': 0, end: 0, cancel: 0, dy: 0, velocity: null};
    const own = [
        g.connect('recognize', () => seen.recognize++),
        g.connect('pan-update', gesture => {
            seen['pan-update']++;
            seen.dy += gesture.get_delta().get_y();
        }),
        g.connect('end', gesture => {
            seen.end++;
            seen.velocity = gesture.get_velocity().get_y();
        }),
        g.connect('cancel', () => seen.cancel++),
    ];
    await pullDown();
    check('Q1 blocked: open before the push', menu().isOpen);
    await push();
    await sleep(800);
    check('Q1 blocked: the sheet stays open (the shell\'s handlers did not run)', menu().isOpen,
        `isOpen ${menu().isOpen} box.translation_y ${menu().box.translation_y}`);
    check('Q1 blocked: the own handlers ran', seen.recognize === 1 && seen['pan-update'] > 0 && seen.end === 1,
        JSON.stringify(seen));
    await closeMenu();

    // given back
    own.forEach(id => g.disconnect(id));
    for (const s of signals)
        GObject.signal_handler_unblock(g, ids[s]);
    const idsAfter = Object.fromEntries(signals.map(s => [s, findHandler(g, s)]));
    check('Q1 restored: the same handler ids are found again', JSON.stringify(ids) === JSON.stringify(idsAfter),
        JSON.stringify(idsAfter));
    await pullDown();
    check('Q1 restored: open before the push', menu().isOpen);
    await push();
    await until(() => !menu().isOpen, 3000);
    check('Q1 restored: a push up closes the sheet again', !menu().isOpen);
    await closeMenu();
}

// Q2: a layout manager of our own on the live grid
const SpikeMeta = GObject.registerClass({
    GTypeName: 'AtollSpikeMeta',
    Properties: {
        'column-span': GObject.ParamSpec.int('column-span', null, null, GObject.ParamFlags.READWRITE,
            -1, GLib.MAXINT32, 1),
    },
}, class SpikeMeta extends Clutter.LayoutMeta {});

// a plain grid with three columns, so the swap is visible; honours column-span (-1: the whole row), allocates the
// placeholder and leaves the overlay's height under the row of an open menu, as the shell's does
const SpikeLayout = GObject.registerClass({GTypeName: 'AtollSpikeLayout'}, class SpikeLayout extends Clutter.LayoutManager {
    constructor(placeholder) {
        super();
        this._placeholder = placeholder;
        this.nColumns = 3;
        this.spacing = 6;
    }

    vfunc_get_child_meta_type() {
        return SpikeMeta.$gtype;
    }

    _span(container, child) {
        const s = this.get_child_meta(container, child).column_span;
        return s === -1 ? this.nColumns : Math.clamp(s, 1, this.nColumns);
    }

    _rows(container) {
        const rows = [];
        let row = null, used = 0;
        for (const child of container) {
            if (!child.visible || child === this._placeholder)
                continue;
            const span = this._span(container, child);
            if (!row || used + span > this.nColumns) {
                row = [];
                rows.push(row);
                used = 0;
            }
            row.push(child);
            used += span;
        }
        return rows;
    }

    vfunc_get_preferred_width(container, _forHeight) {
        return [0, 0];
    }

    vfunc_get_preferred_height(container, forWidth) {
        const rows = this._rows(container);
        let [min, nat] = this._placeholder.get_preferred_height(forWidth);
        for (const row of rows) {
            const h = Math.max(...row.map(c => c.get_preferred_height(-1)[1]));
            min += h;
            nat += h;
        }
        const s = Math.max(0, rows.length - 1) * this.spacing;
        return [min + s, nat + s];
    }

    vfunc_allocate(container, box) {
        const [, overlayHeight] = this._placeholder.get_preferred_height(box.get_width());
        this._placeholder.allocate_available_size(0, 0, box.get_width(), overlayHeight);
        const colWidth = Math.floor((box.get_width() - (this.nColumns - 1) * this.spacing) / this.nColumns);
        const childBox = new Clutter.ActorBox();
        let y = box.y1;
        for (const row of this._rows(container)) {
            const h = Math.max(...row.map(c => c.get_preferred_height(-1)[1]));
            let col = 0;
            for (const child of row) {
                const span = this._span(container, child);
                childBox.set_origin(box.x1 + col * (colWidth + this.spacing), y);
                childBox.set_size(colWidth * span + this.spacing * (span - 1), h);
                child.allocate(childBox);
                col += span;
            }
            y += h + this.spacing;
            if (row.some(c => c.menu?.actor.visible))
                y += overlayHeight;
        }
    }
});

function spans(grid, lm) {
    return grid.get_children().map(c => lm.get_child_meta(grid, c).column_span);
}
function columns(grid) {
    const kids = grid.get_children().filter(c => c.visible && c !== grid.layout_manager._overlay &&
        c !== grid.layout_manager._placeholder);
    return new Set(kids.filter(c => c.allocation.get_width() < grid.allocation.get_width() * 0.6)
        .map(c => Math.round(c.allocation.x1))).size;
}

// the open menu: where it sits against its tile, and how far the next row moved
async function menuPlacement(label, toggle) {
    const grid = menu()._grid;
    const below = () => grid.get_children().find(c => c.visible && c !== toggle &&
        c.allocation.y1 > toggle.allocation.y1 + 1 && c.get_parent() === grid &&
        c.allocation.get_height() > 1);
    await pullDown();
    const t0 = ext(toggle);
    const next = below();
    const nextY0 = next ? Math.round(next.allocation.y1) : null;
    toggle.menu.open(false);
    await sleep(900);
    const menuExt = ext(toggle.menu.actor);
    const placeholder = grid.layout_manager._overlay ?? grid.layout_manager._placeholder;
    const ph = Math.round(placeholder.allocation.get_height());
    const ov = Math.round(menu()._overlay.height);
    const nextY1 = next ? Math.round(next.allocation.y1) : null;
    info(`Q2 ${label}: toggle ${JSON.stringify(t0)} menu.actor ${JSON.stringify(menuExt)}`,
        `placeholder h ${ph} menu._overlay h ${ov} next row y ${nextY0} -> ${nextY1}`,
        `menu.actor parent is menu._overlay: ${toggle.menu.actor.get_parent() === menu()._overlay}`);
    toggle.menu.close(false);
    await sleep(400);
    await closeMenu();
    return {menuTop: menuExt.y, toggleBottom: t0.y + t0.h, ph, ov, shift: next ? nextY1 - nextY0 : null,
        cols: null};
}

async function q2(toggle) {
    const m = menu();
    const grid = m._grid;
    const shellLayout = grid.layout_manager;
    const placeholder = shellLayout._overlay;

    await pullDown();
    const spansShell = spans(grid, shellLayout);
    const colsShell = columns(grid);
    info('Q2 shell layout: spans', JSON.stringify(spansShell), 'columns', colsShell);
    await closeMenu();
    const p0 = await menuPlacement('shell layout', toggle);
    check('Q2 shell layout: the menu opens under its tile and the next row moves by the overlay\'s height',
        Math.abs(p0.menuTop - p0.toggleBottom) <= 1 && p0.shift !== null && Math.abs(p0.shift - p0.ph) <= 2 * 12,
        JSON.stringify(p0));

    // swap: our layout, the spans copied over
    const own = new SpikeLayout(placeholder);
    grid.layout_manager = own;
    grid.get_children().forEach((c, i) => own.child_set_property(grid, c, 'column-span', spansShell[i]));
    await pullDown();
    const colsOwn = columns(grid);
    const spansOwn = spans(grid, own);
    check('Q2 swapped: the grid uses the own layout (three columns)', grid.layout_manager === own && colsOwn === 3,
        `columns ${colsOwn}`);
    check('Q2 swapped: column-span copied into the own meta', JSON.stringify(spansOwn) === JSON.stringify(spansShell),
        JSON.stringify(spansOwn));
    await closeMenu();
    const p1 = await menuPlacement('own layout', toggle);
    check('Q2 swapped: the menu opens under its tile and the next row moves by the overlay\'s height',
        Math.abs(p1.menuTop - p1.toggleBottom) <= 1 && p1.shift !== null && Math.abs(p1.shift - p1.ph) <= 2 * 12,
        JSON.stringify(p1));

    // back, nothing else done: does the shell's meta survive?
    grid.layout_manager = shellLayout;
    const spansBackNaive = spans(grid, shellLayout);
    info('Q2 back (no restore): spans', JSON.stringify(spansBackNaive));
    info('Q2 back (no restore): the shell\'s column-span survived the swap:',
        JSON.stringify(spansBackNaive) === JSON.stringify(spansShell));
    // put them back as recorded
    grid.get_children().forEach((c, i) => shellLayout.child_set_property(grid, c, 'column-span', spansShell[i]));
    await pullDown();
    const colsBack = columns(grid);
    check('Q2 back (spans restored): shell layout, its columns and spans', grid.layout_manager === shellLayout &&
        colsBack === colsShell && JSON.stringify(spans(grid, shellLayout)) === JSON.stringify(spansShell),
    `columns ${colsBack}`);
    check('Q2 back: the placeholder is still the shell layout\'s _overlay and a grid child',
        shellLayout._overlay === placeholder && placeholder.get_parent() === grid);
    await closeMenu();
    const p2 = await menuPlacement('shell layout again', toggle);
    check('Q2 back: the menu opens under its tile and the next row moves as before',
        p2.menuTop - p2.toggleBottom === p0.menuTop - p0.toggleBottom && p2.shift === p0.shift, JSON.stringify(p2));
}

// Q3: the notification list's pan gesture
function addNotifications(n) {
    Main.messageTray.bannerBlocked = true;
    for (let i = 0; i < n; i++) {
        const source = new MessageTray.Source({title: `Spike ${i}`, iconName: 'dialog-information-symbolic'});
        Main.messageTray.add(source);
        source.addNotification(new MessageTray.Notification({
            source, title: `Spike notification ${i}`, body: 'A notification to fill the list', urgency:
                MessageTray.Urgency.LOW,
        }));
    }
}
async function q3() {
    const list = menu()._messageList;
    const sv = list._scrollView;
    const pans = sv.get_actions().filter(a => a instanceof Clutter.PanGesture);
    info('Q3: _scrollView actions', sv.get_actions().map(a => `${a.constructor.name}(${a.name ?? ''})`).join(','));
    // StScrollView brings its own ("StScrollView pan"); the list's has no name and a may-recognize handler
    for (const a of pans) {
        info(`Q3: PanGesture name "${a.name}" may-recognize handler`,
            GObject.signal_handler_find(a, {signalId: 'may-recognize'}),
            'pan-update handler', GObject.signal_handler_find(a, {signalId: 'pan-update'}));
    }
    const listPans = pans.filter(a => a.name !== 'StScrollView pan' &&
        GObject.signal_handler_find(a, {signalId: 'may-recognize'}) > 0);
    check('Q3: exactly one PanGesture on _scrollView is the list\'s (unnamed, with a may-recognize handler)',
        listPans.length === 1, `${listPans.length} of ${pans.length}`);
    const listPan = listPans[0];
    const listAll = list.get_actions().map(a => a.constructor.name).join(',');
    info('Q3: actions on _messageList itself', listAll || '(none)');

    addNotifications(20);
    await sleep(1500);
    await pullDown();
    const adj = sv.vadjustment;
    info('Q3: list', JSON.stringify(ext(sv)), `adj value ${adj.value} upper ${adj.upper} page ${adj.page_size}`);
    check('Q3: the list scrolls (more content than room)', adj.upper > adj.page_size + 50,
        `upper ${adj.upper} page ${adj.page_size}`);
    const e = ext(sv);
    const cx = e.x + e.w / 2;
    const pushUp = () => swipe([cx, e.y + e.h * 0.8], [cx, e.y + e.h * 0.2], 300);

    adj.value = 0;
    await sleep(200);
    await pushUp();
    await sleep(800);
    const scrolledEnabled = adj.value;
    check('Q3 enabled: a push up on the list scrolls it, the sheet stays', scrolledEnabled > 20 && menu().isOpen,
        `adj ${Math.round(scrolledEnabled)} isOpen ${menu().isOpen}`);

    adj.value = 0;
    listPan.enabled = false;
    await sleep(200);
    await pushUp();
    await sleep(800);
    check('Q3 disabled: the same push does not scroll the list', adj.value === 0, `adj ${Math.round(adj.value)}`);
    info('Q3 disabled: the push went to the sheet instead: isOpen', menu().isOpen);
    await closeMenu();

    listPan.enabled = true;
    await pullDown();
    adj.value = 0;
    await sleep(200);
    await pushUp();
    await sleep(800);
    check('Q3 enabled again: the push scrolls again', adj.value > 20 && menu().isOpen,
        `adj ${Math.round(adj.value)} isOpen ${menu().isOpen}`);
    await closeMenu();
}

// Q4: a long touch press on a toggle; the volume slider's menu
async function q4(toggle) {
    let popup = 0, clicked = 0;
    toggle.connect('popup-menu', () => popup++);
    toggle.connect('clicked', () => clicked++);
    await pullDown();
    const plain = menu()._grid.get_children().find(c => c instanceof QuickSettings.QuickToggle &&
        !(c instanceof QuickSettings.QuickMenuToggle) && c.visible);
    let plainPopup = 0, plainClicked = 0;
    plain?.connect('popup-menu', () => plainPopup++);
    plain?.connect('clicked', () => plainClicked++);
    const checked0 = plain?.checked;
    await hold(centre(toggle), 1500);
    await sleep(500);
    info('Q4: a 1.5 s touch press on a QuickMenuToggle: popup-menu', popup, 'clicked', clicked,
        'menu open', toggle.menu.isOpen);
    toggle.menu.close(false);
    await sleep(300);
    if (plain) {
        await hold(centre(plain), 1500);
        await sleep(500);
        info(`Q4: a 1.5 s touch press on ${plain.constructor.name} ("${plain.title}"): popup-menu ${plainPopup} clicked ${plainClicked}`,
            `checked ${checked0} -> ${plain.checked}`);
        if (plain.checked !== checked0)
            plain.checked = checked0;
    }
    // keyboard: the Menu key on the focused toggle
    popup = 0;
    toggle.grab_key_focus();
    const kb = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    kb.notify_keyval(now(), Clutter.KEY_Menu, Clutter.KeyState.PRESSED);
    kb.notify_keyval(now(), Clutter.KEY_Menu, Clutter.KeyState.RELEASED);
    await sleep(500);
    info('Q4: the Menu key on the focused QuickMenuToggle: popup-menu', popup, 'menu open', toggle.menu.isOpen);
    toggle.menu.close(false);
    await closeMenu();

    const output = qs()._volumeOutput?.quickSettingsItems?.[0] ?? menu()._grid.get_children()
        .find(c => c.constructor.name.includes('OutputStreamSlider'));
    const sliders = menu()._grid.get_children().filter(c => c instanceof QuickSettings.QuickSlider)
        .map(c => c.constructor.name);
    info('Q4: sliders in the grid', sliders.join(',') || '(none)');
    check('Q4: the output slider is in the grid', !!output, output?.constructor.name ?? 'none');
    if (output) {
        const items = output.menu?._getMenuItems?.().map(i => i.constructor.name) ?? [];
        check('Q4: the output slider has a menu with a device section',
            !!output.menu && !!output._deviceSection && output.menu.actor.get_parent() === menu()._overlay,
            `menu ${output.menu?.constructor.name} items ${items.join(',')} devices ${output._deviceItems?.size}` +
            ` menuEnabled ${output.menuEnabled} visible ${output.visible}`);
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
    GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 400, () => {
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
        if (menu().isOpen)
            await closeMenu();
    }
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
    info('size class', Main.layoutManager.size_class, 'monitor', JSON.stringify(Main.layoutManager.primaryMonitor));
    Main.overview.hide();
    await until(() => !Main.overview.visible && !Main.overview.animationInProgress, 10000);
    await sleep(1000);

    // a toggle with a menu, first in the grid (headless has no Wi-Fi or Bluetooth)
    const toggle = new QuickSettings.QuickMenuToggle({title: 'Spike', iconName: 'emblem-system-symbolic',
        menuEnabled: true});
    toggle.menu.setHeader('emblem-system-symbolic', 'Spike menu');
    for (let i = 0; i < 3; i++)
        toggle.menu.addAction(`Item ${i}`, () => {});
    menu().insertItemBefore(toggle, menu()._grid.get_first_child());

    await step('F', fields);
    await step('Q1', q1);
    await step('Q2', () => q2(toggle));
    await step('Q4', () => q4(toggle));
    await step('Q3', q3);

    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
