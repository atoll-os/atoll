// portal-width-shell.js: GNOME Shell's automation script for portal-width.sh. Starts the portal backend, has
// portal-width-client.js ask for one dialog after the other, and writes down how large each window is.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const DIALOGS = ['open-with', 'no-app', 'screenshot', 'background', 'share-screen', 'remote-desktop', 'input', 'usb'];

const sleep = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));
const windows = () => global.display.list_all_windows();

async function until(condition) {
    for (let i = 0; i < 80 && !condition(); i++)
        await sleep(100);
    return condition();
}

// GNOME Shell connects to the end of its start only once this file is loaded. If the start was faster, it never calls run()
export function init() {
    if (!Main.layoutManager._startingUp)
        run().catch(logError).finally(() => global.context.terminate());
}

export async function run() {
    const spawn = command => Gio.Subprocess.new(['sh', '-c', command], Gio.SubprocessFlags.NONE);
    const backend = spawn('exec "$PORTAL_BACKEND" --replace > "$PORTAL_LOG" 2>&1');
    Main.overview.hide();
    await sleep(1500);

    for (const name of DIALOGS) {
        const client = spawn(`exec gjs -m "$PORTAL_CLIENT" ${name}`);
        let size = 'none';
        if (await until(() => windows().length > 0)) {
            await sleep(400);
            // as a phone's session does; mutter then goes by the least size the dialog asks for
            windows()[0].maximize();
            await sleep(400);
            const {width, height} = windows()[0].get_frame_rect();
            size = `${width}x${height}`;
        }
        const file = Gio.File.new_for_path(GLib.getenv('PORTAL_OUT'));
        const stream = file.append_to(Gio.FileCreateFlags.NONE, null);
        stream.write_all(new TextEncoder().encode(`${name} ${size}\n`), null);
        stream.close(null);
        windows().forEach(w => w.delete(global.get_current_time()));
        await until(() => windows().length === 0);
        client.force_exit();
    }

    backend.force_exit();
    global.context.terminate();
}
