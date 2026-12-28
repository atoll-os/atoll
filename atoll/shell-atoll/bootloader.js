// "Restart to Bootloader…" in the power menu, for a device whose device tree declares the bootloader as a reboot mode (the
// 6T: pm8998's pon node has mode-bootloader). The item, the question and the restart are restartto.js's.
import Gio from 'gi://Gio';

import {RestartTo} from './restartto.js';

const DEVICE_TREE = '/proc/device-tree';
const MODE = 'bootloader';

// Whether a node anywhere under `root` has the property mode-bootloader, the reboot-mode binding's name for it
export function hasBootloaderMode(root = DEVICE_TREE) {
    const stack = [Gio.File.new_for_path(root)];
    while (stack.length) {
        const dir = stack.pop();
        let children;
        try {
            children = dir.enumerate_children('standard::name,standard::type',
                Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        } catch {
            continue;
        }
        for (const info of children) {
            if (info.get_name() === `mode-${MODE}`)
                return true;
            if (info.get_file_type() === Gio.FileType.DIRECTORY)
                stack.push(dir.get_child(info.get_name()));
        }
        children.close(null);
    }
    return false;
}

export class RestartToBootloader extends RestartTo {
    // deviceTree: the kernel's; a test passes its own
    constructor({gettext: _, deviceTree = DEVICE_TREE, ...rest}) {
        super({
            gettext: _,
            mode: hasBootloaderMode(deviceTree) ? MODE : null,
            label: _('Restart to Bootloader…'),
            title: _('Restart to Bootloader'),
            description: _('The phone restarts into its bootloader (fastboot mode), where it can be flashed ' +
                'from a computer. Unsaved work is lost.'),
            rank: 2,
            ...rest,
        });
    }
}
