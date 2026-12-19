// The screenshot chord's side of the shell: which accelerators are power and volume down, whether a screenshot may be
// taken, and the shot, taken and stored as GNOME Shell's own Print key does it (the 'screenshot' keybinding in
// screenshot.js: the whole stage, the shell's sound, the file and the clipboard, the "Screenshot captured" banner).
//
// Its filter comes first (accelerators.js), before the power key's handlers (powerkey.js, proximity, stayawake,
// idleinhibit): a lone power press reaches them 150 ms late, and a chord's press never does, so Stay Awake or playing
// music does not lock the phone instead of taking the shot. A screenshot is refused where the panel is off (mutter's
// PowerSaveMode, powerkey.js's DisplayPanel: such a press wakes the phone, at once), on the lock and unlock screens
// (the PIN pad) and the login screen, and under a system-modal prompt such as the keyring's (the owner: no keyring
// screenshots); there a key goes on at once.
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {captureScreenshot} from 'resource:///org/gnome/shell/ui/screenshot.js';

import {addAcceleratorFilter} from './accelerators.js';
import {DisplayPanel} from './powerkey.js';
import {ScreenshotChord} from './screenshotchord.js';
import {POWER_KEYCODE} from './stayawake.js';

// xkb keycode on Wayland: the evdev KEY_VOLUMEDOWN (114) + 8
const VOLUME_DOWN_KEYCODE = 122;

async function shoot() {
    try {
        const [content] = await new Shell.Screenshot().screenshot_stage_to_content();
        await captureScreenshot(content.get_texture(), null, 1, null);
    } catch (e) {
        logError(e, 'Atoll: screenshot chord');
    }
}

function screenshotAllowed(panel) {
    const refused = Shell.ActionMode.LOCK_SCREEN | Shell.ActionMode.UNLOCK_SCREEN | Shell.ActionMode.LOGIN_SCREEN |
        Shell.ActionMode.SYSTEM_MODAL;
    return !panel.isOff() && !Main.screenShield?.locked && !(Main.actionMode & refused);
}

export class ScreenshotChordKeys {
    constructor() {
        this._panel = new DisplayPanel();
        this._chord = new ScreenshotChord({
            allowed: () => screenshotAllowed(this._panel),
            shoot: () => {
                console.log('Atoll: screenshot chord: volume down and power, a screenshot');
                shoot();
            },
            setTimer: (ms, callback) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
                callback();
                return GLib.SOURCE_REMOVE;
            }),
            clearTimer: id => GLib.source_remove(id),
        });
        this._restore = addAcceleratorFilter(Main.shellDBusService, (action, device, timestamp, pass) => {
            // looked up at each press: gsd-media-keys grabs its keys again when it restarts, under new actions
            const kind = action === Meta.KeyBindingAction.NONE ? null
                : action === global.display.get_keybinding_action(POWER_KEYCODE, 0) ? 'power'
                    : action === global.display.get_keybinding_action(VOLUME_DOWN_KEYCODE, 0) ? 'volumedown' : null;
            if (kind)
                this._chord.press(kind, pass);
            else
                pass();
        }, {first: true});
        if (!this._restore)
            console.error('Atoll: screenshot chord: the keys cannot be taken; the chord does nothing');
    }

    // a key still waiting goes on first, through the filters after this one
    destroy() {
        this._chord.destroy();
        this._restore?.();
        this._restore = null;
        this._panel.destroy();
    }
}
