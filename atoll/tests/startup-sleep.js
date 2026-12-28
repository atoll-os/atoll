// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
// startup-sleep.sh imports this into its copy of shell@atoll's extension.js: it runs as the extension is loaded, before
// its enable(), and has the shell do what it does when the phone goes to sleep, or idle, right then.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as LoginManager from 'resource:///org/gnome/shell/misc/loginManager.js';
import {PresenceStatus} from 'resource:///org/gnome/shell/misc/gnomeSession.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const which = GLib.getenv('STARTUP_CASE');
const sleep = asleep => LoginManager.getLoginManager().emit('prepare-for-sleep', asleep);

// as on the phone, where the session locks 60 s after the screen went off (96_atoll-screen-lock.gschema.override)
export const settings = [new Gio.Settings({schema_id: 'org.gnome.desktop.screensaver'}),
    new Gio.Settings({schema_id: 'org.gnome.desktop.lockdown'})];
settings[0].set_uint('lock-delay', which === 'asleep-without-delay' ? 0 : 60);
settings[1].set_boolean('disable-lock-screen', which === 'never-locked');

if (which.startsWith('asleep') || which === 'never-locked')
    sleep(true);
if (which === 'asleep-and-back')
    sleep(false);
if (which === 'idle')
    Main.screenShield._onStatusChanged(PresenceStatus.IDLE);
globalThis.startupSleep = {before: `shown ${Main.screenShield.lockScreenShown}, locked ${Main.screenShield.locked}`,
    shown: Main.screenShield.lockScreenShown};
