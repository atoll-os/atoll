// keyboard-fit.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll at a phone's size, with a
// GTK window of a client of its own and the on-screen keyboard opened and closed by hand.
//   A  a maximized window: with the keyboard up it ends at the keys, full width, still maximized horizontally (which is
//      what the client's tiled look comes from) and not vertically
//   B  the keyboard gone: maximized both ways, as high as before
//   C  a window maximized only vertically: fitted as well, and only vertically maximized again afterwards
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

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
    while (Date.now() < end) {
        if (cond())
            return true;
        await sleep(100);
    }
    return cond();
}

const window = () => global.display.list_all_windows().find(w => w.title === 'atoll-gestures');
const state = w => {
    const r = w.get_frame_rect();
    return `h ${w.maximized_horizontally} v ${w.maximized_vertically} ${r.x},${r.y} ${r.width}x${r.height}`;
};
const keysTop = () => {
    const monitor = Main.layoutManager.keyboardMonitor;
    return monitor.y + monitor.height - Main.keyboard._keyboard.allocation.get_height();
};
const bottom = w => {
    const r = w.get_frame_rect();
    return r.y + r.height;
};

async function keyboardUp(w) {
    Main.keyboard._keyboard.open(true);
    await until(() => Main.keyboard._keyboard._keyboardVisible && w.__keyboardMoved);
    await until(() => Math.abs(bottom(w) - keysTop()) <= 1);
    await sleep(500);
}
async function keyboardDown(w) {
    Main.keyboard._keyboard.close(true);
    await until(() => !w.__keyboardMoved && w.maximized_vertically);
    await sleep(500);
}

// GNOME Shell connects to the end of its start only once this file is loaded. If the start was faster, it never calls run()
export function init() {
    if (!Main.layoutManager._startingUp)
        run().catch(logError).finally(() => global.context.terminate());
}

export async function run() {
    try {
        new Gio.Settings({schema_id: 'org.gnome.desktop.a11y.applications'}).set_boolean('screen-keyboard-enabled', true);
        if (Main.sessionMode.isLocked)
            Main.screenShield.deactivate(false);
        await until(() => !Main.sessionMode.isLocked && Main.keyboard._keyboard);

        const launcher = new Gio.SubprocessLauncher({
            flags: Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_SILENCE,
        });
        // no portal answers on the test's bus (GTK waits for one), and the software renderer will do
        launcher.setenv('GDK_DEBUG', 'no-portals', true);
        launcher.setenv('GSK_RENDERER', 'cairo', true);
        launcher.setenv('GTK_A11Y', 'none', true);
        launcher.spawnv(['gjs', '-m', `${DIR}/gestures-client.js`]);
        await until(() => window(), 30000);
        Main.overview.hide();
        const w = window();
        w.maximize();
        w.activate(global.get_current_time());
        await until(() => !Main.overview.visible && w.maximized_vertically && global.display.focus_window === w);
        await sleep(1000);

        // ---- A ----
        const before = state(w);
        const full = w.get_frame_rect();
        await keyboardUp(w);
        const up = w.get_frame_rect();
        check('A the window ends at the keys, full width', Math.abs(bottom(w) - keysTop()) <= 1 &&
            up.height < full.height && up.width === full.width, `${state(w)}, keys at ${keysTop()}, before ${before}`);
        check('A still maximized horizontally: tiled, not floating', w.maximized_horizontally && !w.maximized_vertically, state(w));

        // ---- B ----
        await keyboardDown(w);
        check('B the keyboard gone: as it was', state(w) === before, `${state(w)}, before ${before}`);

        // ---- C ----
        w.set_unmaximize_flags(Meta.MaximizeFlags.HORIZONTAL);
        await until(() => !w.maximized_horizontally);
        await sleep(500);
        const vertical = state(w);
        check('C a window maximized only vertically', !w.maximized_horizontally && w.maximized_vertically, vertical);
        await keyboardUp(w);
        check('C fitted above the keys', Math.abs(bottom(w) - keysTop()) <= 1, `${state(w)}, keys at ${keysTop()}`);
        await keyboardDown(w);
        check('C still not maximized horizontally afterwards', !w.maximized_horizontally && w.maximized_vertically, state(w));
    } catch (e) {
        failures++;
        say('FAIL', `${e}\n${e.stack}`);
    }
    say(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`);
    global.context.terminate();
}
