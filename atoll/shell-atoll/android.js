// "Restart to Android…" in the power menu, for a phone with an Android beside Atoll. Its device package says so in
// /etc/vibeos/android, the file VibeOS's power menu reads too (extension/powermenu.js), with the line
//   reboot=<mode>   the reboot parameter that starts Android ("recovery" on the Mi 10T Pro, whose recovery partition
//                   holds Android's boot image)
// VibeOS's other line, helper=<path>, is not known here: no phone of Atoll's needs it.
// The item, the question and the restart are restartto.js's.
import GLib from 'gi://GLib';

import {RestartTo} from './restartto.js';

const CONF = '/etc/vibeos/android';

// The reboot parameter that starts Android, or null without an Android
export function androidMode(conf = CONF) {
    let text;
    try {
        text = new TextDecoder().decode(GLib.file_get_contents(conf)[1]);
    } catch {
        return null;
    }
    return text.match(/^\s*reboot\s*=\s*(\S+)\s*$/m)?.[1] ?? null;
}

export class RestartToAndroid extends RestartTo {
    // conf: the device package's file; a test passes its own
    constructor({gettext: _, conf = CONF, ...rest}) {
        super({
            gettext: _,
            mode: androidMode(conf),
            label: _('Restart to Android…'),
            title: _('Restart to Android'),
            description: _('The phone restarts into the Android beside Atoll. A restart there leads back to Atoll. ' +
                'Unsaved work is lost.'),
            rank: 1,
            ...rest,
        });
    }
}
