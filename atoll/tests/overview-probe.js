// overview-probe.js: an automation script for a headless GNOME Shell Mobile (overview-probe.sh). For each GTK
// renderer in PROBE_RENDERERS it opens gestures-client.js's window while the overview is shown, leaves the overview,
// shows it again and checks that the window's card is drawn at full size, saving a screenshot of each step. On the
// 6T the shell renders on the phone's GPU, so the screenshots show what the phone's session would.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const DIR = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
const say = (...a) => console.log(['TEST', ...a].join(' '));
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

const windowTitled = title => global.display.list_all_windows().find(w => w.title === title);
const settled = shown => () => Main.overview.visible === shown && !Main.overview.animationInProgress;

function spawnClient(title, renderer) {
    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDIN_PIPE});
    launcher.setenv('GDK_DEBUG', 'no-portals', true);
    launcher.setenv('GSK_RENDERER', renderer, true);
    launcher.setenv('GTK_A11Y', 'none', true);
    const proc = launcher.spawnv(['gjs', '-m', `${DIR}/gestures-client.js`, title]);
    return () => proc.get_stdin_pipe().write_all(new TextEncoder().encode('quit\n'), null);
}

async function shoot(path) {
    const stream = Gio.File.new_for_path(path).replace(null, false, Gio.FileCreateFlags.NONE, null);
    await new Shell.Screenshot().screenshot(false, stream);
    stream.close(null);
}

// the window's largest card: the overview may hold a second, smaller one (the workspace thumbnails)
function cardOf(metaWindow) {
    const previews = [];
    const walk = actor => {
        if (actor.constructor?.name === 'WindowPreview' && actor.metaWindow === metaWindow)
            previews.push(actor);
        for (const c of actor.get_children?.() ?? [])
            walk(c);
    };
    walk(Main.layoutManager.overviewGroup);
    const area = a => a.get_transformed_size().reduce((x, y) => x * y, 1);
    return previews.sort((a, b) => area(b) - area(a))[0] ?? null;
}

let started = false, failed = 0;
export function init() {
    if (!Main.layoutManager._startingUp)
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => (run().catch(e => {
            logError(e);
            Meta.exit(Meta.ExitCode.ERROR);
        }), GLib.SOURCE_REMOVE));
}

export async function run() {
    if (started)
        return;
    started = true;
    Main.screenShield.deactivate(false);
    await until(() => !Main.screenShield.locked && Main.sessionMode.currentMode === 'atoll', 30000);
    const out = GLib.getenv('PROBE_OUT') ?? DIR;
    for (const renderer of (GLib.getenv('PROBE_RENDERERS') ?? 'gl vulkan').split(' ')) {
        const title = `probe-${renderer}`;
        Main.overview.show();
        await until(settled(true), 10000);
        const quit = spawnClient(title, renderer);
        const mapped = await until(() => windowTitled(title)?.get_compositor_private()?.mapped, 60000);
        await sleep(1500);
        Main.overview.hide();
        await until(settled(false), 10000);
        await shoot(`${out}/${renderer}-app.png`);
        Main.overview.show();
        await until(settled(true), 10000);
        await sleep(1500);
        await shoot(`${out}/${renderer}-overview.png`);
        const card = mapped ? cardOf(windowTitled(title)) : null;
        const [w, h] = card?.get_transformed_size() ?? [0, 0];
        const ok = mapped && card?.scale_x === 1 && card?.scale_y === 1 && w > 0 && h > 0;
        failed += ok ? 0 : 1;
        say(ok ? 'PASS' : 'FAIL', renderer, `mapped ${!!mapped}`,
            `card scale ${card?.scale_x}x${card?.scale_y} size ${Math.round(w)}x${Math.round(h)}`);
        Main.overview.hide();
        await until(settled(false), 10000);
        quit();
        await until(() => !windowTitled(title), 10000);
    }
    say(failed ? `${failed} FAILED` : 'ALL PASSED');
    Meta.exit(failed ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
