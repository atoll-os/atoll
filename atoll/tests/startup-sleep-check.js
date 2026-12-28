// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
// startup-sleep.sh's automation script. It looks from init() on: run() only comes once the startup is complete.
import GLib from 'gi://GLib';

import {ExtensionState} from 'resource:///org/gnome/shell/misc/extensionUtils.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const which = GLib.getenv('STARTUP_CASE');
const say = (...a) => console.log(['TEST', ...a].join(' '));
let failures = 0;
function check(name, ok, detail = '') {
    say(ok ? 'PASS' : 'FAIL', `${which}: ${name}`, detail);
    if (!ok)
        failures++;
}

const extension = () => Main.extensionManager.lookup('shell@atoll');

function report() {
    const layout = Main.layoutManager, shield = Main.screenShield;
    const state = `holds ${layout._startupHolds}, locked ${shield.locked}, lock screen shown ${shield.lockScreenShown}`;
    check('before the extension is enabled, the lock screen is shown only after a sleep or idle',
        startupSleep.shown === (which !== 'awake'), startupSleep.before);
    if (which === 'never-locked') {
        check('a session that does not lock stays hidden', !shield.locked && !global.stage.visible, state);
    } else {
        check('the stage is shown', global.stage.visible, state);
        check('on the lock screen, locked', shield.locked && shield.lockScreenShown &&
            Main.sessionMode.currentMode === 'unlock-dialog', `${state}, ${Main.sessionMode.currentMode}`);
    }
    check('shell@atoll is active', extension()?.state === ExtensionState.ACTIVE, extension()?.error ?? '');
    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    global.context.terminate();
}

export function init() {
    if (!Main.layoutManager.holdStartup) {
        say('SKIP');
        global.context.terminate();
        return;
    }
    // the hidden stage is to stay hidden, so that one takes its time
    let waited = 0;
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
        waited += 200;
        const starting = extension()?.state !== ExtensionState.ACTIVE && extension()?.state !== ExtensionState.ERROR;
        if (waited < (which === 'never-locked' ? 5000 : 15000) && (starting || !global.stage.visible))
            return GLib.SOURCE_CONTINUE;
        report();
        return GLib.SOURCE_REMOVE;
    });
}

export async function run() {
    await new Promise(() => {});
}
