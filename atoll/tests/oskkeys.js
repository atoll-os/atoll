// oskkeys.sh's automation script, inside GNOME Shell started with --mode=atoll. A GTK window has a text field, and the
// keys of GNOME's on-screen keyboard are pressed one after the other:
//   A  a slip is put right by the space after it; the strip has the correction in its middle, alone in bold
//   B  backspace takes it back, the next one deletes; held down, it takes back and does not delete as it is let go
//   C  two spaces make a full stop, and the next letter is a capital where the field asks for it
//   D  a word broken off by a key that moves the cursor is left alone
//   E  a password is typed as the keys say
//   F  with the part gone the keyboard's functions are its own again
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const DIR = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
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

function client(kind) {
    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDOUT_PIPE});
    for (const [name, value] of [['GDK_DEBUG', 'no-portals'], ['GSK_RENDERER', 'cairo'], ['GTK_A11Y', 'none']])
        launcher.setenv(name, value, true);
    const app = {text: null, proc: launcher.spawnv(['gjs', '-m', `${DIR}/oskkeys-client.js`, kind])};
    const out = new Gio.DataInputStream({base_stream: app.proc.get_stdout_pipe()});
    const read = () => out.read_line_async(GLib.PRIORITY_DEFAULT, null, (stream, result) => {
        const [line] = stream.read_line_finish_utf8(result);
        if (line === null)
            return;
        app.text = JSON.parse(line);
        read();
    });
    read();
    app.shown = async () => {
        await until(() => global.display.focus_window?.title === `oskkeys-${kind}` && app.text !== null &&
            Main.inputMethod.currentFocus);
        Main.keyboard._keyboard.open();
        await sleep(800);
    };
    return app;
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
async function press(accept, ms = 0) {
    const key = findKey(accept);
    key.press();
    if (ms) {
        key.longPressBegin();
        await sleep(ms);
    }
    key.release();
    await sleep(120);
}
const isBackspace = key => key._icon?.icon_name === 'osk-delete-symbolic';
async function type(text) {
    for (const ch of text) {
        const page = keyboard()._layers[ch !== ch.toLowerCase() ? 'shift' : 'default'];
        if (keyboard()._currentPage !== page)
            keyboard()._setActiveLevel(ch !== ch.toLowerCase() ? 'shift' : 'default');
        await press(key => key._commitString === ch);
    }
}

async function test() {
    new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.applications'}).set_boolean('screen-keyboard-enabled', true);
    if (Main.sessionMode.isLocked)
        Main.screenShield.deactivate(false);
    await until(() => !Main.sessionMode.isLocked && Main.modalCount === 0 && keyboard());
    Main.overview.hide();
    let app = client('text');
    await app.shown();
    const is = async (name, text) => check(name, await until(() => app.text === text, 3000), JSON.stringify(app.text));
    const parts = Main.extensionManager.lookup('shell@atoll').stateObj;
    const words = [...parts._parts.values()].map(p => p.part ?? p).find(p => p.typed && p.deleted);

    // the word list is read in the background
    await type('x');
    await until(() => words._words.lexicon);
    await press(isBackspace);
    await is('A the field is empty', '');

    await type('see teh');
    await sleep(200);
    const buttons = keyboard()._suggestions._buttons;
    const weights = buttons.map(b => b.get_theme_node().get_font().get_weight());
    check('A the strip has the correction and the word as typed', buttons[0].label === 'the' && buttons[1].label === 'teh',
        buttons.map(b => b.label).join('|'));
    check('A the correction alone is in bold', weights[0] > weights[1] && weights[1] === weights[2], weights.join(' '));
    await type(' ');
    await is('A the space corrects', 'see the ');

    await press(isBackspace);
    await is('B backspace takes it back', 'see teh ');
    await press(isBackspace);
    await is('B the next one deletes', 'see teh');
    await type(' becasue ');
    await is('B another slip, the first left alone', 'see teh because ');
    await press(isBackspace, 300);
    await is('B held down it takes back and no more', 'see teh becasue ');
    await type('ok');
    await is('B and the keys go on', 'see teh becasue ok');

    await type('  ');
    await is('C two spaces make a full stop', 'see teh becasue ok. ');

    await type('thigns');
    keyboard()._keyboardController.keyvalPress(0xff53);
    keyboard()._keyboardController.keyvalRelease(0xff53);
    await sleep(120);
    await type(' ');
    await is('D a word the cursor left is left alone', 'see teh becasue ok. thigns ');
    app.proc.force_exit();
    await sleep(500);

    app = client('password');
    await app.shown();
    await type('becasue  ');
    await is('E a password is as typed', 'becasue  ');

    const controller = keyboard()._keyboardController;
    const laidOver = Object.hasOwn(controller, 'commit') && Object.hasOwn(controller, 'toggleDelete');
    words._keys.destroy();
    check('F the functions are the keyboard\'s again', laidOver && !['commit', 'toggleDelete', 'keyvalPress'].some(f =>
        Object.hasOwn(controller, f)));
    words._keys = null;
    app.proc.force_exit();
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
