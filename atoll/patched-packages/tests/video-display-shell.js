// SPDX-FileCopyrightText: The Atoll authors
// SPDX-License-Identifier: MIT
// video-display.sh's automation script, inside a headless GNOME Shell: starts video-display-app.js, tells it what to
// show, and adds to what it prints
//   video|page|menu|later COLOR   what is seen of the video, the page, the menu, and the page after it changed
//   app runs|died                 whether the app is still there at the end
//   done
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

Gio._promisify(Shell.Screenshot.prototype, 'pick_color');

const sleep = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

// GNOME Shell connects to the end of its start only once this file is loaded. If the start was faster, it never calls run()
export function init() {
    if (!Main.layoutManager._startingUp)
        run().catch(logError).finally(() => global.context.terminate());
}

export async function run() {
    const path = GLib.getenv('VIDEO_OUT');
    const lines = () => new TextDecoder().decode(GLib.file_get_contents(path)[1]).split('\n');
    const say = text => {
        const stream = Gio.File.new_for_path(path).append_to(Gio.FileCreateFlags.NONE, null);
        stream.write_all(new TextEncoder().encode(`${text}\n`), null);
        stream.close(null);
    };
    const look = async (what, x, y) => {
        const [color] = await new Shell.Screenshot().pick_color(x, y);
        const {red, green, blue} = color;
        const name = Object.entries({red, green, blue})
            .filter(([, value]) => value > 150).map(([key]) => key).join('+');
        say(`${what} ${name === 'red+green+blue' ? 'white' : name || 'dark'}`);
    };

    const app = Gio.Subprocess.new(
        ['sh', '-c', 'exec gjs -m "$VIDEO_APP" >> "$VIDEO_OUT"'], Gio.SubprocessFlags.NONE);
    let died = false;
    app.wait_async(null, () => {
        died = true;
    });
    for (let i = 0; i < 200 && !died && !lines().includes('ready'); i++)
        await sleep(100);
    Main.overview.hide();
    await sleep(1000);

    await look('video', 200, 400);
    app.send_signal(10);
    await sleep(1500);
    await look('page', 200, 700);
    app.send_signal(12);
    await sleep(1500);
    await look('menu', 200, 300);
    await look('later', 200, 700);
    say(`app ${died ? 'died' : 'runs'}`);
    app.force_exit();
    say('done');
}
