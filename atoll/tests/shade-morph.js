// shade-morph.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll: the shade between collapsed and
// expanded (shell-atoll/shadelayout.js, shademorph.js), with a finger of a virtual touchscreen that stops at expansions of
// 0, .1, .25, .5, .75, .9 and 1. The maths alone is shade-geometry.js's; here it is what the actors do.
//
//   A  the finger draws the tiles: every tile of the row is one and the same actor from the round button to the tile, its way
//      is monotonic, nothing that shows overlaps or is outside the sheet, the icon keeps its size and stands still in the tile
//   B  the notifications and the handle move with the sheet's edge, and the edge with the finger
//   C  back half way: the same places at the same expansions, and collapsed and expanded look as before, pixel for pixel
//   D  the title and the arrow show only once they have room
//   E  a release goes on with the finger's velocity, without a step back; a finger catches the shade on its way
//   F  from the second page: nothing overlaps, and the shade is on the first page when it is collapsed
//   G  without animations the finger switches between the two states, nothing is shown between
//   H  the keyboard: the first button first, along the row without expanding, past it the shade expands
//   I  the screen turned half way; a tile hidden half way
//   K  a tile that changes its height or goes while the shade moves counts at once, and the next one in the row is round
//   J  disabling the extension half way gives the tiles back as the shell made them
import Clutter from 'gi://Clutter';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Layout from 'resource:///org/gnome/shell/ui/layout.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {QuickMenuToggle, QuickSlider, QuickToggle, SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';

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

async function closeMenu() {
    menu().close({animate: false});
    await until(() => !menu().isOpen, 3000);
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

const STEPS = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1];
const list = () => menu()._messageList;
const contentOf = tile => (tile._menuButton ? tile._box.get_first_child() : tile);
// a frame drawn after the last change
const drawn = () => new Promise(resolve => {
    const id = global.stage.connect('after-paint', () => {
        global.stage.disconnect(id);
        resolve();
    });
    global.stage.queue_redraw();
}).then(() => sleep(30));

const alpha = actor => {
    let a = 1;
    for (let p = actor; p && p !== menu().box; p = p.get_parent())
        a *= p.visible ? p.opacity / 255 : 0;
    return a;
};

// what the shade looks like now: the items by child of the grid
function look() {
    const g = extents(grid());
    const items = new Map();
    for (const child of grid().get_children()) {
        if (!child.visible || child === part()._shape.placeholder)
            continue;
        const content = isTile(grid(), child) ? contentOf(child) : null;
        const icon = content?._icon;
        items.set(child, {
            name: child.tileId ?? child.constructor.name, ...extents(child), alpha: alpha(child),
            icon: icon ? {...extents(icon), alpha: alpha(icon)} : null,
            title: content ? alpha(content._title) : null,
            arrow: child._menuButton?.visible ? {...extents(child._menuButton), alpha: alpha(child._menuButton)} : null,
            main: content ? extents(content) : null,
        });
    }
    const box = extents(menu().box);
    // now, not when a check looks at the frame: the shade has moved on by then
    const [, y, , h] = grid().get_clip();
    const clip = {top: g.y + y, bottom: g.y + y + h, left: g.x, right: g.x + g.w};
    return {expansion: part().expansion, items, grid: g, clip, box, list: extents(list()), handle: extents(part().handle)};
}

// what is wrong in a frame: items that show and overlap, or are outside the sheet
function wrong(frame) {
    const bad = [];
    const at = `at ${frame.expansion.toFixed(2)}`;
    const {clip} = frame;
    const seen = [...frame.items.values()].filter(i => i.alpha > 0.02 && i.w > 0).map(i => {
        const [x1, x2] = [Math.max(i.x, clip.left), Math.min(i.x + i.w, clip.right)];
        const [y1, y2] = [Math.max(i.y, clip.top), Math.min(i.y + i.h, clip.bottom)];
        return {name: i.name, x1, x2, y1, y2};
    }).filter(i => i.x2 - i.x1 > 0.5 && i.y2 - i.y1 > 0.5);
    for (const i of seen) {
        if (i.x1 < frame.box.x || i.x2 > frame.box.x + frame.box.w || i.y1 < frame.box.y || i.y2 > frame.handle.y + 8)
            bad.push(`${i.name} outside ${at}`);
        for (const j of seen) {
            if (i !== j && i.x1 < j.x2 - 0.5 && j.x1 < i.x2 - 0.5 && i.y1 < j.y2 - 0.5 && j.y1 < i.y2 - 0.5)
                bad.push(`${i.name} on ${j.name} ${at}`);
        }
    }
    return [...new Set(bad)];
}

const same = (a, b, eps = 1.01) => ['x', 'y', 'w', 'h'].every(k => Math.abs(a[k] - b[k]) <= eps);
// the items that show in one of two looks and are at other places in the other, or as visible as they were not; EPS px for the
// finger, which stops the shade within a pixel or two
function differ(a, b, eps = 1.01) {
    const beside = (frame, item) => item.x >= frame.grid.x + frame.grid.w || item.x + item.w <= frame.grid.x;
    return [...a.items].filter(([child, item]) => {
        const other = b.items.get(child);
        if (other && beside(a, item) && beside(b, other))
            return false;
        return !other || !same(item, other, eps) || Math.abs(item.alpha - other.alpha) > 0.05 * eps;
    }).map(([child, item]) => `${item.name} ${measures(item)}, now ${measures(b.items.get(child))}`);
}
const measures = i => (i ? `${i.x.toFixed(1)},${i.y.toFixed(1)} ${i.w.toFixed(1)}x${i.h.toFixed(1)} alpha ${i.alpha.toFixed(2)}` : 'gone');
// '' or how look B is not look A
function deviation(a, b, eps) {
    const items = differ(a, b, eps);
    return items.length ? `expansion ${a.expansion.toFixed(4)}, now ${b.expansion.toFixed(4)}: ${items.join('; ')}` : '';
}

async function pixels() {
    const stream = Gio.MemoryOutputStream.new_resizable();
    const e = extents(menu().box);
    // under the top bar's row, which has the clock
    const top = Math.ceil(extents(grid()).y) - 4;
    const screenshot = new Shell.Screenshot();
    await new Promise((resolve, reject) => screenshot.screenshot_area(Math.round(e.x), top, Math.round(e.w),
        Math.round(e.y + e.h - top), stream, (o, r) => {
            try {
                resolve(screenshot.screenshot_area_finish(r));
            } catch (error) {
                reject(error);
            }
        }));
    stream.close(null);
    // the pixels, not the file: a PNG has the time in it
    const image = GdkPixbuf.Pixbuf.new_from_stream(Gio.MemoryInputStream.new_from_bytes(stream.steal_as_bytes()), null);
    return {width: image.width, height: image.height, bytes: image.get_pixels(), stride: image.rowstride, n: image.n_channels};
}
// where two pictures of the sheet differ: '' or how much
function pictureDiff(a, b) {
    if (a.width !== b.width || a.height !== b.height)
        return `${a.width}x${a.height} and ${b.width}x${b.height}`;
    let count = 0;
    let [x1, y1, x2, y2] = [a.width, a.height, 0, 0];
    for (let y = 0; y < a.height; y++) {
        for (let x = 0; x < a.width; x++) {
            const i = y * a.stride + x * a.n;
            if (Math.max(...[0, 1, 2].map(c => Math.abs(a.bytes[i + c] - b.bytes[i + c]))) > 2) {
                count++;
                [x1, y1, x2, y2] = [Math.min(x1, x), Math.min(y1, y), Math.max(x2, x), Math.max(y2, y)];
            }
        }
    }
    return count ? `${count} pixels in ${x1},${y1} to ${x2},${y2}` : '';
}

// a finger that stays down: at(x, y) puts it there or moves it
class Finger {
    async down(x, y) {
        this.x = x;
        this.y = y;
        touchscreen().notify_touch_down(now(), 0, x, y);
        await sleep(20);
    }

    async to(y, ms = 100) {
        const from = this.y;
        const steps = Math.max(1, Math.round(ms / 10));
        for (let i = 1; i <= steps; i++) {
            this.y = from + (y - from) * i / steps;
            touchscreen().notify_touch_motion(now(), 0, this.x, this.y);
            await sleep(10);
        }
    }

    // until the shade is at EXPANSION, by the finger alone
    async toExpansion(expansion) {
        for (let i = 0; i < 8 && Math.abs(part().expansion - expansion) > 0.004; i++) {
            await this.to(this.y + (expansion - part().expansion) * part()._range(), 60);
            await this.arrived();
        }
        await drawn();
    }

    // until the menu's pan has the finger where it is, also before it has gone far enough to be a pan. A movement reaches
    // it through the input thread and a frame, on a busy machine after to() is over: the shade is still on its way then,
    // and a correction from there goes wrong
    async arrived() {
        const pan = menu()._panGesture;
        const seen = () => (pan.get_points().length ? pan.get_point_event(0).get_coords()[1] : NaN);
        if (!await until(() => Math.abs(seen() - this.y) < 0.01, 5000))
            throw new Error(`the finger is at ${this.y}, the menu's pan has it at ${seen()}`);
    }

    async up() {
        touchscreen().notify_touch_up(now(), 0);
        await sleep(20);
    }
}
// where a finger can start without meeting a tile's click
const start = () => centre(part().handle);
const monotonic = values => {
    const signs = new Set(values.slice(1).map((v, i) => v - values[i]).filter(d => Math.abs(d) > 1.01).map(Math.sign));
    return signs.size <= 1;
};

async function open() {
    if (!menu().isOpen) {
        menu().open({animate: false});
        await until(() => menu().isOpen, 3000);
    }
    await sleep(400);
}

async function phone() {
    ({isTile} = await import(ext().dir.get_child('shadetiles.js').get_uri()));
    check('the shade part is on', part().active, `missing ${part().missing}`);
    if (!part().active)
        return;
    global.force_animations = true;
    await until(() => St.Settings.get().enable_animations, 2000);

    // more tiles than a page, some on, some with a menu, one title too long for a tile
    const tiles = [];
    for (let i = 0; i < 12; i++) {
        const tile = addTile(`test.${i}`, i % 3 === 0 ? QuickMenuToggle : QuickToggle);
        tile.title = i === 4 ? 'A title too long for any tile' : `Tile ${i}`;
        tile.checked = i % 4 === 0;
        if (i === 0)
            tile.subtitle = 'Network';
        if (tile.menu)
            tile.menu.addAction('Item', () => {});
        tiles.push(tile);
    }
    settings().set_strv('quick-settings-tile-order', tiles.map(t => t.tileId));
    // a slider above the tiles, as the phone has
    const slider = new QuickSlider({iconName: 'audio-volume-medium-symbolic'});
    const system = grid().get_children().find(c => c.constructor.name === 'SystemItem');
    menu().insertItemBefore(slider, system.get_next_sibling(), part().layout.nColumns > 2 ? 4 : 2);
    addNotifications(2);
    await sleep(700);

    const down = new Map();
    await step('A', async () => {
        await open();
        const row = part().rowTiles;
        // the icons are loaded by processes of their own: once nothing has changed for a while
        let before = await pixels();
        for (let still = 0, i = 0; still < 3 && i < 40; i++) {
            await sleep(150);
            const next = await pixels();
            still = pictureDiff(before, next) ? 0 : still + 1;
            before = next;
        }
        const finger = new Finger();
        const [x, y] = start();
        await finger.down(x, y);
        const track = [];
        for (const e of STEPS) {
            await finger.toExpansion(e);
            const frame = look();
            down.set(e, frame);
            track.push([finger.y, frame]);
        }
        const frames = [...down.values()];
        check('A: the finger stops the shade at every step', frames.every((f, i) => Math.abs(f.expansion - STEPS[i]) < 0.01),
            frames.map(f => f.expansion.toFixed(3)).join(' '));
        const bad = frames.flatMap(wrong);
        check('A: nothing that shows overlaps or is outside the sheet', bad.length === 0, bad.slice(0, 5).join('; '));
        const turned = [...frames[0].items].filter(([child]) => ['x', 'y', 'w', 'h', 'alpha'].some(k =>
            !monotonic(frames.map(f => f.items.get(child)[k] * (k === 'alpha' ? 100 : 1))))).map(([, i]) => i.name);
        check('A: every way is monotonic', turned.length === 0, turned.join(' '));
        check('A: collapsed, a button is the grid\'s tile, round, and the others do not show',
            row.length === part().rowCount && row.every(t => frames[0].items.get(t).w === frames[0].items.get(t).h) &&
            [...frames[0].items].every(([c, i]) => row.includes(c) ? i.alpha === 1 : i.alpha === 0));
        check('A: expanded, it has the grid\'s width', row.every(t => frames.at(-1).items.get(t).w > 2 * frames[0].items.get(t).w));
        const icons = row.map(t => frames.map(f => ({icon: f.items.get(t).icon, tile: f.items.get(t)})));
        check('A: its icon is there at every step, in one size and at one place of the tile', icons.every(way => way.every(
            ({icon, tile}) => icon.alpha === 1 && icon.w === way[0].icon.w && icon.h === way[0].icon.h &&
                Math.abs(icon.x - tile.x - (way[0].icon.x - way[0].tile.x)) <= 2 &&
                Math.abs(icon.y + icon.h / 2 - tile.y - tile.h / 2) <= 1)));
        const middle = icons.map(([{icon, tile}]) => icon.x + icon.w / 2 - tile.x - tile.w / 2);
        check('A: and in the middle of the round button', middle.every(d => Math.abs(d) < 0.6), middle.map(d => d.toFixed(1)).join(' '));
        check('A: no other actor stands in for a tile', menu()._innerBox.get_children().length === 4 &&
            grid().get_children().every(c => frames[0].items.has(c) || !c.visible || c === part()._shape.placeholder));
        const holes = frames.slice(0, -1).flatMap(f => row.map(t => f.items.get(t)).filter(i => !same(i.main, i))
            .map(i => `${i.name} at ${f.expansion.toFixed(2)}`));
        check('A: the tile\'s first button is as large as the tile on the way, a menu\'s arrow lies on it', holes.length === 0,
            holes.join(' '));

        // B
        const edge = frames.map(f => f.grid.y + f.grid.h);
        const gaps = frames.map((f, i) => [f.handle.y - edge[i], f.list.y - edge[i]]);
        check('B: the handle and the notifications keep their distance to the edge', gaps.every(([a, b]) =>
            Math.abs(a - gaps[0][0]) <= 1.01 && Math.abs(b - gaps[0][1]) <= 1.01), gaps.map(g => g.map(Math.round)).join(' '));
        const linear = frames.every((f, i) => Math.abs(edge[i] - edge[0] - f.expansion * (edge.at(-1) - edge[0])) <= 1.01);
        check('B: the edge follows the expansion on a straight line', linear, edge.map(Math.round).join(' '));
        // but for the last step, where the finger goes a little further than the shade can
        const moved = track.slice(2, -1).map(([fy, f], i) => (fy - track[1 + i][0]) - ((f.grid.y + f.grid.h) - edge[1 + i]));
        check('B: and is under the finger all the time', moved.every(d => Math.abs(d) <= 2), moved.map(d => d.toFixed(1)).join(' '));

        // C: back up with the same finger
        const back = [];
        for (const e of [0.9, 0.75, 0.5, 0.25, 0.1]) {
            await finger.toExpansion(e);
            back.push(deviation(down.get(e), look(), 3));
        }
        check('C: on the way back everything is where it was on the way down', back.every(d => !d),
            back.filter(d => d).join(' | '));
        await finger.toExpansion(0.5);
        const again = deviation(down.get(0.5), look(), 3);
        check('C: turned round again half way', !again, again);
        await finger.toExpansion(0);
        await finger.up();
        await settled();
        const collapsed = deviation(down.get(0), look());
        check('C: collapsed again, the shade is as before', part().state === 'collapsed' && !collapsed,
            `${part().state} ${collapsed}`);
        const changed = pictureDiff(before, await pixels());
        check('C: pixel for pixel', !changed, changed);

        // D
        const early = frames.filter(f => f.expansion < 0.3).flatMap(f => row.map(t => f.items.get(t))
            .filter(i => i.title > 0 || i.arrow?.alpha > 0).map(i => i.name));
        check('D: a round button has no title and no arrow', early.length === 0, early.join(' '));
        const full = row.map(t => frames.at(-1).items.get(t));
        check('D: a tile has them', full.every(i => i.title === 1 && (!i.arrow || i.arrow.alpha === 1)));
        const shy = frames.flatMap(f => row.map(t => f.items.get(t)).filter(i => i.arrow?.alpha > 0 &&
            (i.arrow.x < i.icon.x + i.icon.w || i.arrow.x + i.arrow.w > i.x + i.w + 0.5)).map(i => `${i.name} ${f.expansion}`));
        check('D: an arrow that shows is in the tile, clear of the icon', shy.length === 0, shy.join(' '));
    });

    await step('C2', async () => {
        await open();
        part().expand();
        await settled();
        // the shell's own look of the tiles at rest: neither the style nor a box is this part's
        const before = await pixels();
        part().collapse();
        await settled();
        part().expand();
        await settled();
        const changed = pictureDiff(before, await pixels());
        check('C: expanded again after a collapse, pixel for pixel', !changed, changed);
        const styled = part().rowTiles.filter(t => contentOf(t).style || contentOf(t)._title.get_parent().has_clip);
        check('C: expanded, the tiles have the shell\'s own style and no clip', styled.length === 0);
    });

    // the expansions of every frame while FN runs and the shade settles
    async function record(fn) {
        const seen = [];
        const id = global.stage.connect('after-paint', () => {
            if (part().expansion !== seen.at(-1)?.[1])
                seen.push([now() / 1000, part().expansion]);
        });
        await fn();
        await settled();
        global.stage.disconnect(id);
        return seen;
    }

    await step('E', async () => {
        await open();
        const finger = new Finger();
        const range = part()._range();
        const {Spring} = await import(ext().dir.get_child('shademotion.js').get_uri());
        const {SETTLE_SPRING} = await import(ext().dir.get_child('shadecollapse.js').get_uri());
        // what the release asks for
        let release = null;
        const collapse = part();
        const animateTo = collapse.animateTo;
        collapse.animateTo = function (target, velocity = 0, onDone = null) {
            release = {target, velocity, from: this.expansion, at: now() / 1000};
            animateTo.call(this, target, velocity, onDone);
        };
        // [ms, expansion] as it is set: the frame is drawn some ms later
        const set = [];
        const setExpansion = collapse._setExpansion;
        collapse._setExpansion = function (expansion) {
            set.push([now() / 1000, expansion]);
            setExpansion.call(this, expansion);
        };
        let speed = 0;
        let seen = [];
        // again if the machine was too busy to move the finger at a finger's speed
        for (let i = 0; i < 5 && speed < range * 0.55 / 180 / 3; i++) {
            part()._setExpansion(0);
            await drawn();
            set.length = 0;
            seen = await record(async () => {
                const [x, y] = start();
                await finger.down(x, y);
                const from = now();
                await finger.to(y + range * 0.55, 180);
                speed = range * 0.55 / ((now() - from) / 1000);
                await finger.up();
            });
        }
        delete collapse.animateTo;
        delete collapse._setExpansion;
        const after = seen.filter(([t]) => t >= release.at);
        check('E: a release goes on to expanded, without a step back', part().state === 'expanded' &&
            after.every(([, e], i) => i === 0 || e >= after[i - 1][1] - 1e-6), `${part().state}, ${after.length} frames`);
        check('E: with the finger\'s velocity', release.velocity > speed * 0.4 && release.velocity < speed * 2.5,
            `${speed.toFixed(2)} -> ${release.velocity.toFixed(2)} px/ms`);
        // how far the frames are from the spring with VELOCITY, on average (px)
        const moving = set.filter(([t, e]) => t >= release.at && e < 1);
        const off = velocity => {
            const spring = new Spring({from: release.from * range, to: range, velocity, ...SETTLE_SPRING});
            return moving.reduce((sum, [t, e]) => sum + Math.abs(e * range - Math.min(range, spring.valueAt(t - release.at))), 0) /
                Math.max(1, moving.length);
        };
        info(`E: ${moving.length} frames after the release, ${off(release.velocity).toFixed(1)} px from the spring with the ` +
            `finger's velocity, ${off(0).toFixed(1)} px from one without`);
        // a busy machine draws a frame late: 1.0 px off was seen for the right spring, 3.3 for the one without the velocity
        check('E: from the moment of the release on, frame by frame', moving.length > 0 && off(release.velocity) <= 2 &&
            off(release.velocity) < off(0) / 2,
            `${off(release.velocity).toFixed(1)} ${off(0).toFixed(1)}`);

        // caught on its way; again if the machine was so busy that the shade was there before the finger
        const seenCaught = [];
        let caught = 0;
        for (let i = 0; i < 5 && caught === 0; i++) {
            if (i > 0) {
                await finger.up();
                await settled();
                part()._setExpansion(1);
                await drawn();
            }
            part().collapse();
            await until(() => part().expansion < 0.7, 2000);
            const [x] = start();
            await finger.down(x, extents(grid()).y + extents(grid()).h * 0.5);
            for (let j = 0; j < 20 && part().settling; j++)
                await finger.to(finger.y + 3, 10);
            await finger.arrived();
            caught = part().expansion;
        }
        for (let i = 0; i < 6; i++) {
            await finger.to(finger.y + 5, 20);
            await finger.arrived();
            seenCaught.push(part().expansion);
        }
        check('E: a finger catches the shade on its way and takes it along', caught > 0 && caught < 1 && !part().settling &&
            Math.abs(seenCaught[0] - caught) < 0.1 && seenCaught.at(-1) > caught, `${caught.toFixed(2)} ${seenCaught.map(e => e.toFixed(2))}`);
        await finger.up();
        await settled();
        const tapped = await record(async () => {
            part()._setExpansion(0);
            await sleep(100);
            await tap(centre(part().handle));
        });
        check('E: a tap on the handle takes the same way, frame by frame', part().state === 'expanded' &&
            tapped.filter(([, e]) => e > 0 && e < 1).length >= 4, `${tapped.length} frames`);
    });

    await step('F', async () => {
        await open();
        part().expand();
        await settled();
        part()._pager.goTo(1);
        await until(() => part()._pager.pos === 1, 3000);
        await sleep(200);
        const second = look();
        const finger = new Finger();
        const [x, y] = start();
        await finger.down(x, y);
        const bad = [];
        const dots = [];
        for (const e of [0.95, 0.9, 0.8, 0.7, 0.6, 0.5, 0.3, 0.1]) {
            await finger.toExpansion(e);
            bad.push(...wrong(look()));
            dots.push(part()._pager.dots._currentPosition);
        }
        check('F: the dots go back to the first with the pages', dots[0] > 0 && dots[0] < 1 && dots.at(-1) === 0 &&
            dots.every((d, i) => i === 0 || d <= dots[i - 1]), dots.map(d => d.toFixed(2)).join(' '));
        check('F: from the second page nothing overlaps on the way', bad.length === 0, bad.slice(0, 5).join('; '));
        const row = deviation(down.get(0.1), look(), 3);
        check('F: the row comes from the first page', !row, row);
        await finger.toExpansion(1);
        check('F: back down before the end it is the second page again', part()._pager.pos === 1 && differ(second, look()).length === 0);
        await finger.toExpansion(0);
        await finger.up();
        await settled();
        check('F: collapsed, the shade is on the first page', part().state === 'collapsed' && part()._pager.pos === 0 &&
            differ(down.get(0), look()).length === 0);
        part().expand();
        await settled();
        check('F: and expands to it', differ(down.get(1), look()).length === 0);
    });

    await step('G', async () => {
        const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        iface.set_boolean('enable-animations', false);
        await until(() => !St.Settings.get().enable_animations, 2000);
        await open();
        const finger = new Finger();
        const range = part()._range();
        let held = null;
        const seen = await record(async () => {
            const [x, y] = start();
            await finger.down(x, y);
            await finger.to(y + range * 0.6, 200);
            held = part().state;
            await finger.up();
        });
        check('G: without animations nothing is shown between the states', seen.every(([, e]) => e === 0 || e === 1) &&
            held === 'expanded' && part().state === 'expanded', `${seen.map(([, e]) => e)} ${held}`);
        iface.reset('enable-animations');
        await until(() => St.Settings.get().enable_animations, 2000);
    });

    await step('H', async () => {
        await open();
        const row = part().rowTiles;
        global.stage.set_key_focus(null);
        await sleep(100);
        menu().actor.navigate_focus(null, St.DirectionType.TAB_FORWARD, false);
        await sleep(100);
        check('H: the first button has the focus, not the system row, and the shade stays collapsed',
            row[0].contains(global.stage.key_focus) && part().state === 'collapsed', part().state);
        const along = [];
        for (let i = 1; i < row.length; i++) {
            menu().actor.navigate_focus(global.stage.key_focus, St.DirectionType.TAB_FORWARD, false);
            await sleep(30);
            along.push(row[i].contains(global.stage.key_focus));
        }
        check('H: the next ones follow, a menu\'s arrow does not', along.every(Boolean) && part().state === 'collapsed', `${along}`);
        menu().actor.navigate_focus(global.stage.key_focus, St.DirectionType.TAB_FORWARD, false);
        await settled();
        check('H: past the last one the shade expands', part().state === 'expanded', part().state);
    });

    // the grid's request is already out when the tile changes, so clutter says nothing more about it
    await step('K', async () => {
        await open();
        const tile = part().rowTiles[1];
        const rest = grid().height;
        for (const [name, before] of [['as the shade moves', () => part()._setExpansion(0.01)],
            ['after the part was asked for its row', () => {
                grid().queue_relayout();
                part().rowTiles;
            }]]) {
            before();
            tile.style = 'min-height: 90px;';
            part()._setExpansion(0);
            await drawn();
            await drawn();
            check(`K: a tile that gets higher ${name} is seen`, grid().height >= 90, `${rest} -> ${grid().height}`);
            before();
            tile.style = null;
            part()._setExpansion(0);
            await drawn();
            await drawn();
            check(`K: and one that gets lower ${name}`, grid().height === rest, `${rest}, now ${grid().height}`);
            before();
            tile.visible = false;
            part()._setExpansion(0);
            check(`K: a tile hidden ${name} leaves the row`, !part().rowTiles.includes(tile));
            tile.visible = true;
            await sleep(100);
        }

        // an idle callback waits as long as frames are drawn: the tiles that move up have to be round without one
        const collapse = part();
        const row = collapse.rowTiles;
        collapse._queueRebuild = () => {};
        row[1].visible = row[2].visible = false;
        await drawn();
        const next = collapse.rowTiles.filter(t => !row.includes(t));
        const frame = look();
        check('K: tiles that move up into the row are round in the next frame', next.length === 2 && next.some(t => t._menuButton) &&
            next.every(t => same(frame.items.get(t).main, frame.items.get(t)) && frame.items.get(t).w === frame.items.get(t).h),
            next.map(t => `${t.tileId}: ${frame.items.get(t).w}, inside ${frame.items.get(t).main.w}`).join(' '));
        delete collapse._queueRebuild;
        row[1].visible = row[2].visible = true;
        await sleep(300);
        await closeMenu();
    });

    await step('I', async () => {
        await open();
        part()._setExpansion(0.5);
        await drawn();
        const gone = part().rowTiles[1];
        settings().set_strv('quick-settings-hidden-tiles', [gone.tileId]);
        await sleep(300);
        check('I: a tile hidden half way: the next one takes its place in the row', !gone.visible && !part().rowTiles.includes(gone) &&
            part().rowTiles.length === part().rowCount && wrong(look()).length === 0, wrong(look()).join('; '));
        settings().reset('quick-settings-hidden-tiles');
        await sleep(300);
        const was = monitor().width;
        await turn(1);
        await sleep(800);
        const {width} = monitor();
        info(`I: the screen turned: ${was} -> ${width} wide, open ${menu().isOpen}, ${part().active ? part().state : 'off'}`);
        await open();
        for (const e of [0.5, 0, 1]) {
            part()._setExpansion(e);
            await sleep(150);
            const bad = wrong(look());
            check(`I: turned, at ${e} nothing overlaps`, width !== was && bad.length === 0 &&
                part().rowTiles.length === part().rowCount, bad.join('; '));
        }
        part()._setExpansion(0.5);
        await turn(0);
        await sleep(800);
        await open();
        // where the finger had stopped it
        part()._setExpansion(down.get(0.5).expansion);
        await sleep(200);
        const turnedBack = deviation(down.get(0.5), look());
        check('I: turned back, the same places again', !turnedBack, turnedBack);
    });

    await step('J', async () => {
        await open();
        part()._setExpansion(0.5);
        await drawn();
        const row = part().rowTiles;
        ext().stateObj.disable();
        await sleep(300);
        const kept = grid().get_children().filter(c => c instanceof St.Widget).flatMap(c => {
            const content = isTile(grid(), c) ? contentOf(c) : null;
            const actors = [c, content, content?._icon, content?._title.get_parent(), c._menuButton].filter(Boolean);
            return actors.filter(a => a.opacity !== 255 || a.has_clip || a.translation_x !== 0 ||
                [...a.get_constraints()].length > 0 || a.get_actions().some(g => g instanceof Clutter.LongPressGesture) ||
                (a === content && a.style)).map(a => `${c.tileId ?? c.constructor.name}: ${a.constructor.name}`);
        });
        check('J: disabled half way, the tiles have nothing of this part left', kept.length === 0, kept.join(' '));
        check('J: nor the grid', !grid().has_clip && row.every(t => !t._menuButton || t._menuButton.can_focus));
        menu().open({animate: false});
        await sleep(500);
        check('J: the shell\'s shade shows them in its columns', row.every(t => t.width > 2 * t.height));
        await closeMenu();
        ext().stateObj.enable();
        await until(running, 30000);
        await sleep(500);
    });
}

// the screen turned by TRANSFORM quarters
async function turn(transform) {
    const call = (method, args) => new Promise((resolve, reject) => Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig',
        '/org/gnome/Mutter/DisplayConfig', 'org.gnome.Mutter.DisplayConfig', method, args, null, 0, -1, null, (bus, r) => {
            try {
                resolve(bus.call_finish(r));
            } catch (e) {
                reject(e);
            }
        }));
    const [serial, monitors] = (await call('GetCurrentState', null)).recursiveUnpack();
    const [[connector], modes] = monitors[0];
    await call('ApplyMonitorsConfig', new GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})',
        [serial, 1, [[0, 0, 1, transform, true, [[connector, modes[0][0], {}]]]], {}]));
}

export async function run() {
    if (started)
        return;
    started = true;
    Main.screenShield.deactivate(false);
    await until(() => !Main.screenShield.locked && Main.sessionMode.currentMode === 'atoll', 30000);
    await until(running, 30000);
    if (!Main.panel._panGesture || Layout.SizeClass?.XSMALL === undefined) {
        say('SKIP', 'no size classes and no pull-down gesture: not GNOME Shell Mobile');
        Meta.exit(Meta.ExitCode.SUCCESS);
        return;
    }
    Main.overview.hide();
    await until(() => !Main.overview.visible && !Main.overview.animationInProgress, 10000);
    await sleep(1000);
    info(`monitor ${monitor().width}x${monitor().height}, size class ${Main.layoutManager.size_class}`);
    await phone();
    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
