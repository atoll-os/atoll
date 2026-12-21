// lock-screen-keyboard.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll at a phone's size,
// with the on-screen keyboard enabled. The questions PAM would ask are put to the unlock dialog's own prompt (no GDM
// here), and a file in the test's directory stands in for the screen lock's form.
//   A  the PIN keypad: no on-screen keyboard, the hidden entry has no key focus
//   B  a message from PAM does not put the entry's row on the keypad
//   C  the keypad's keyboard key: a finger-sized entry with the focus, the keyboard up, entry and buttons above it, the
//      sheet as high as with the keypad, and the typed PIN's length submits nothing
//   D  back at the clock the keyboard goes, and the next swipe up shows the keypad again
//   E  "Use PIN" goes back to the keypad
//   F  a password user: no keyboard on the clock, the entry and its question at the prompt, also after the clock, and
//      no "Use PIN"
//   G  a password user's first key on a hardware keyboard, typed on the clock, reaches the entry
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as UserVerifier from 'resource:///org/gnome/shell/gdm/userVerifier.js';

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

const dialog = () => Main.screenShield._dialog;
const prompt = () => dialog()._authPrompt;
const osk = () => Main.layoutManager.keyboardBox.visible && Main.keyboard._keyboard?._keyboardVisible === true;
const entryFocused = () => global.stage.key_focus === prompt()._entry.clutter_text;
const rect = actor => {
    const [x, y] = actor.get_transformed_position();
    const [w, h] = actor.get_transformed_size();
    return {x, y, w, h, bottom: y + h};
};
const sheetHeight = () => Math.round(rect(dialog()._promptBox).h);

const answers = [];
const ask = () => prompt()._onAskQuestion({
    serviceName: 'gdm-password', question: 'Password:', secret: true,
    answerHandler: answer => answers.push(answer),
});

// the prompt built anew, as at a lock, and its question asked while the clock is up
async function lockPrompt() {
    dialog()._showClock();
    await sleep(400);
    dialog()._maybeDestroyAuthPrompt();
    dialog()._ensureAuthPrompt();
    await sleep(200);
    ask();
    await sleep(500);
}
async function showPrompt() {
    dialog()._showPrompt();
    await sleep(900);
}
async function showClock() {
    dialog()._showClock();
    await sleep(900);
}
async function keyboardKey() {
    dialog()._pinUnlockKeyboard.emit('show-full-keyboard');
    await sleep(900);
}
const keypadShown = () => dialog()._pinUnlockKeyboard?.get_paint_opacity() > 0 &&
    dialog()._pinEntryIndicator.get_paint_opacity() > 0;

async function cases(form) {
    await lockPrompt();
    await showPrompt();
    check('A: the keypad is shown', keypadShown());
    check('A: no on-screen keyboard over it', !osk());
    check('A: the hidden entry has no focus', !entryFocused(), `${global.stage.key_focus}`);
    const keypadSheet = sheetHeight();

    prompt()._onShowMessage({message: 'Place your finger on the reader', type: UserVerifier.MessageType.INFO});
    await sleep(900);
    check('B: a message leaves the entry\'s row away', !prompt()._nextButton.mapped);

    await lockPrompt();
    await showPrompt();
    await keyboardKey();
    const entry = prompt()._entry;
    check('C: the entry has the focus', entry.mapped && entryFocused(), `${global.stage.key_focus}`);
    check('C: the on-screen keyboard is up', osk());
    const top = rect(Main.keyboard._keyboard).y;
    check('C: the entry is finger-sized', rect(entry).h >= 40, `${rect(entry).h} px`);
    const below = [entry, dialog()._useKeypadButton, dialog()._passwordEmergencyButton];
    check('C: the entry and the buttons are above the keyboard',
        below.every(a => a?.mapped && rect(a).bottom <= top),
        `keyboard at ${top}, ${below.map(a => a?.mapped ? Math.round(rect(a).bottom) : 'unmapped')}`);
    check('C: the sheet is as high as with the keypad', sheetHeight() === keypadSheet,
        `${sheetHeight()}, ${keypadSheet}`);
    const before = answers.length;
    entry.text = '123456';
    await sleep(300);
    check('C: a password of the PIN\'s length is not sent by itself', answers.length === before);

    await showClock();
    check('D: no on-screen keyboard on the clock', !osk());
    await showPrompt();
    check('D: the keypad again after the clock', keypadShown() && !osk() && !prompt()._entry.mapped);

    await keyboardKey();
    prompt()._entry.text = 'ab';
    dialog()._useKeypadButton?.emit('clicked', 1);
    await sleep(900);
    check('E: "Use PIN" goes back to the keypad', keypadShown() && !osk() && !prompt()._entry.mapped);
    check('E: what was typed is gone', prompt()._entry.text === '', prompt()._entry.text);

    GLib.file_set_contents(form, 'password\n');
    await lockPrompt();
    check('F: no keyboard on the clock', !osk());
    await showPrompt();
    const asked = () => prompt()._entry.mapped && entryFocused() && osk() && prompt()._entry.hint_text === 'Password';
    check('F: the entry with its question and the keyboard', asked(), prompt()._entry.hint_text);
    check('F: no "Use PIN"', !dialog()._useKeypadButton?.mapped);
    await showClock();
    check('F: the keyboard goes with the clock', !osk());
    await showPrompt();
    check('F: the entry is back after the clock', asked(), prompt()._entry.hint_text);

    await lockPrompt();
    const keys = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    keys.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_a, Clutter.KeyState.PRESSED);
    keys.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_a, Clutter.KeyState.RELEASED);
    await sleep(900);
    check('G: the first key reaches the entry', prompt()._entry.text === 'a', `"${prompt()._entry.text}"`);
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

    if (Main.layoutManager.size_class === undefined) {
        say('SKIP');
        Meta.exit(Meta.ExitCode.SUCCESS);
        return;
    }

    // no GDM to verify against: leave the verification pending
    UserVerifier.ShellUserVerifier.prototype._getUserVerifierProxies = () => new Promise(() => {});
    new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.applications'})
        .set_boolean('screen-keyboard-enabled', true);
    await sleep(1500);
    // the lock's fade to black, which nothing lifts without an idle monitor's activity
    Main.screenShield._shortLightbox.lightOff();
    Main.screenShield._longLightbox.lightOff();

    // the dialog looks its form file up by the user's name: a name that leads into the test's directory
    const form = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'screen-lock-form']);
    GLib.file_set_contents(form, 'pin 6\n');
    dialog()._userName = `../../../..${form}`;

    await cases(form);

    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
