// keypreview.sh's automation script, inside GNOME Shell started with --mode=atoll at 360x780. A finger (a virtual touch
// screen) on the keys of GNOME's on-screen keyboard:
//   A  a letter: its card is above the key, on the screen, and the key stays where it is; it goes after the finger
//   B  the screen's edges, the top row, the space bar, a long press, two fingers
//   C  a password field: no card, and no lifted key either
//   D  shift: once for one capital, tapped twice for all until it is tapped again (GNOME's own, kept)
//   E  a keyboard made anew has cards; with the part gone the shell lifts its keys again
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Keyboard from 'resource:///org/gnome/shell/ui/keyboard.js';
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
async function until(cond, ms = 10000) {
    const end = Date.now() + ms;
    while (Date.now() < end && !cond())
        await sleep(20);
    return cond();
}

const keyboard = () => Main.keyboard._keyboard;
function findKey(accept, actor = keyboard()._currentPage) {
    if (actor.keyButton)
        return accept(actor) ? actor : null;
    for (const child of actor.get_children()) {
        const key = findKey(accept, child);
        if (key)
            return key;
    }
    return null;
}
const letter = ch => findKey(key => key._commitString === ch);
const box = actor => {
    const {origin, size} = actor.get_transformed_extents();
    return {x: origin.x, y: origin.y, right: origin.x + size.width, bottom: origin.y + size.height,
        toString: () => `${Math.round(origin.x)},${Math.round(origin.y)} ${Math.round(size.width)}x${Math.round(size.height)}`};
};

async function test() {
    new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.applications'}).set_boolean('screen-keyboard-enabled', true);
    if (Main.sessionMode.isLocked)
        Main.screenShield.deactivate(false);
    await until(() => !Main.sessionMode.isLocked && Main.modalCount === 0 && keyboard());
    Main.overview.hide();
    const finger = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    await sleep(800);
    const now = () => GLib.get_monotonic_time();
    const down = async (key, slot = 0) => {
        const b = box(key.keyButton);
        finger.notify_touch_down(now(), slot, (b.x + b.right) / 2, (b.y + b.bottom) / 2);
        await sleep(60);
    };
    const up = async (slot = 0, ms = 200) => {
        finger.notify_touch_up(now(), slot);
        await sleep(ms);
    };
    const tap = async (key, ms) => {
        await down(key);
        await up(0, ms);
    };
    const field = (Type, y) => {
        const entry = new Type({style_class: 'search-entry', x: 20, y, width: 320});
        Main.uiGroup.add_child(entry);
        return entry;
    };
    const focus = async entry => {
        entry.grab_key_focus();
        await until(() => Main.inputMethod.currentFocus);
        keyboard().open();
        await sleep(900);
    };
    const entry = field(St.Entry, 60);
    await focus(entry);

    const extension = Main.extensionManager.lookup('shell@atoll').stateObj;
    const i = extension._running.indexOf('keypreview');
    const part = extension._parts[i];
    const card = part._card;

    let key = letter('g');
    const rest = `${box(key.keyButton)}`;
    const keys = `${box(keyboard())}`;
    await down(key);
    let c = box(card), k = box(key.keyButton);
    check('A the letter is on a card', card.visible && card.text === 'g', card.text);
    check('A above its key', c.bottom <= k.y && c.bottom > k.y - 12 && c.x < k.x && c.right > k.right, `${c} / ${k}`);
    check('A nothing else moved', `${k}` === rest && `${box(keyboard())}` === keys, `${k} / ${rest}`);
    await up(0, 20);
    check('A it stays a moment', card.visible);
    await sleep(200);
    check('A and goes', !card.visible && entry.text === 'g', entry.text);

    for (const ch of ['q', 'p']) {
        key = letter(ch);
        await down(key);
        c = box(card);
        k = box(key.keyButton);
        check(`B ${ch}: on the screen`, card.visible && c.x >= 0 && c.right <= 360 && c.x <= k.x && c.right >= k.right && c.bottom <= k.y, `${c}`);
        await up();
    }
    await down(letter(' '));
    check('B the space bar has none', !card.visible);
    await up();
    await down(letter('e'));
    await sleep(900);
    check('B a long press has its accents instead', !card.visible && letter('e').keyButton.checked);
    letter('e')._hideSubkeys();
    await up();
    key = findKey(q => /^[a-z]$/.test(q._commitString) && !q._extendedKeys.length);
    await down(key);
    await sleep(900);
    check('B a key without accents keeps its card', card.visible && card.text === key._commitString, card.text);
    await up();
    await down(letter('d'));
    await down(letter('l'), 1);
    check('B two fingers: the card is the second one\'s', card.visible && card.text === 'l', card.text);
    await up(0, 120);
    check('B and stays with it as the first one goes', card.visible && card.text === 'l');
    await up(1);
    check('B and goes', !card.visible);

    const type = async text => {
        entry.text = '';
        for (const ch of text)
            await tap(findKey(q => q._commitString?.toLowerCase() === ch), 60);
    };
    const shift = () => findKey(q => /osk-(shift|caps)/.test(q._icon?.icon_name));
    keyboard()._setActiveLevel('default');
    await tap(shift(), 500);
    await type('ab');
    check('D shift tapped once: one capital', entry.text === 'Ab', entry.text);
    await sleep(500);
    await tap(shift(), 40);
    await tap(shift(), 40);
    await down(letter('C'));
    check('D the card has the capital', card.text === 'C', card.text);
    await up();
    await type('abc');
    check('D tapped twice: all capitals', entry.text === 'ABC', entry.text);
    await sleep(500);
    await tap(shift(), 100);
    await type('ab');
    check('D tapped again: none', entry.text === 'ab', entry.text);

    const password = field(St.PasswordEntry, 120);
    await focus(password);
    key = letter('g');
    const quiet = `${box(key.keyButton)}`;
    await down(key);
    check('C a password: no card, no lifted key', !card.visible && `${box(key.keyButton)}` === quiet, `${box(key.keyButton)} / ${quiet}`);
    await up();
    check('C but it is typed', password.text === 'g');
    await focus(entry);

    const a11y = new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.applications'});
    a11y.set_boolean('screen-keyboard-enabled', false);
    await until(() => !keyboard());
    a11y.set_boolean('screen-keyboard-enabled', true);
    await until(() => keyboard());
    await focus(entry);
    await down(letter('g'));
    check('E a keyboard made anew has cards', card.visible && card.text === 'g');
    await up();

    // haptics lay over the same function, later: gone before, as when the extension is switched off
    const j = extension._running.indexOf('keyhaptics');
    extension._running.splice(j, 1);
    extension._parts.splice(j, 1)[0].destroy();
    extension._running.splice(i, 1);
    extension._parts.splice(i, 1);
    const ours = Keyboard.Keyboard.prototype._addRowKeys;
    part.destroy();
    key = letter('g');
    await down(key);
    check('E the part gone: the shell\'s own function, and its lifted key', key.translation_y === -34 &&
        Keyboard.Keyboard.prototype._addRowKeys !== ours, `${key.translation_y}`);
    await up();
    // not destroyed: St may crash after an entry that had the focus is (atoll-os/gnome-shell-mobile#36)
    entry.hide();
    password.hide();
}

// GNOME Shell connects to the end of its start only once this file is loaded. If the start was faster, it never calls run()
export function init() {
    if (!Main.layoutManager._startingUp)
        run().catch(logError).finally(() => global.context.terminate());
}

export async function run() {
    try {
        await test();
    } catch (e) {
        say('FAIL', `${e}\n${e.stack}`);
        failures++;
    }
    if (!failures)
        say('ALL PASSED');
    global.context.terminate();
}
