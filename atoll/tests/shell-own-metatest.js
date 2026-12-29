// SPDX-FileCopyrightText: The Atoll authors
// SPDX-License-Identifier: MIT
// shell-own.sh's stand-in for MetaTest's TestMonitor. The shell has one virtual monitor from the start, and that is the
// one a test gets; for the same size on its side it is turned, and for one more of the size it has, turned upside down:
// a test may wait for monitors-changed. As with mutter's own, the stage has the new size when new() returns.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const WIDTH = @WIDTH@;
const HEIGHT = @HEIGHT@;

function turn(transform, width, height) {
    const gdctl = Gio.Subprocess.new(
        ['@GDCTL@', 'set', '--logical-monitor', '--primary', '--monitor', 'Meta-0', '--transform', transform],
        Gio.SubprocessFlags.NONE);
    // gdctl asks this very process, so waiting for it must not stop the main loop
    let done = false, late = false;
    gdctl.wait_check_async(null, (_gdctl, result) => {
        done = true;
        try {
            gdctl.wait_check_finish(result);
        } catch (e) {
            logError(e, 'gdctl');
        }
    });
    const timeout = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 20, () => {
        late = true;
        return GLib.SOURCE_CONTINUE;
    });
    while (!late && !(done && global.stage.width === width && global.stage.height === height))
        GLib.MainContext.default().iteration(true);
    GLib.source_remove(timeout);
    if (late)
        throw new Error(`The screen did not turn to ${width}x${height}, it is ${global.stage.width}x${global.stage.height}`);
}

let transform = null;       // null: the shell's own monitor, not given to the test yet

export const TestMonitor = {
    new(_context, width, height) {
        if (!(width === WIDTH && height === HEIGHT) && !(width === HEIGHT && height === WIDTH))
            throw new Error(`A monitor of ${width}x${height}, but the shell has one of ${WIDTH}x${HEIGHT}`);
        const [upright, reversed] = width === WIDTH ? ['normal', '180'] : ['90', '270'];
        const first = transform === null && width === global.stage.width && height === global.stage.height;
        transform = transform === upright ? reversed : upright;
        if (!first)
            turn(transform, width, height);
        return {destroy() {}};
    },
};
