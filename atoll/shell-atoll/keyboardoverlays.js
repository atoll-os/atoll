// Which windows make room for the on-screen keyboard themselves: those of an app whose desktop file says
// X-Vibeos-Keyboard=overlay, or that claimed the keys while it runs (vibeos.Shell's HandleKeyboard, keyboardclaims.js).
//
// Copied from VibeOS's shell extension (extension/keyboard/keyboard.js at 772f20d3: keyboardKey with the fix of
// ca4d0bd3, keyboardOverlays and keyboardClaimChanged of f46f811f), GPL-2.0-or-later; Copyright 2026 pulpoff and
// Pascal Garber. Changes for Atoll: only these functions of VibeOS's keyboard; a claim places the window with GNOME
// Shell Mobile's own _animateWindow, which fits a maximized window above the keys where VibeOS's slides it.
import GioUnix from 'gi://GioUnix';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {keyboardClaimed} from './keyboardclaims.js';

const OVERLAY_KEY = 'X-Vibeos-Keyboard';

function windowApp(window) {
    return window ? Shell.WindowTracker.get_default().get_window_app(window) : null;
}

const appId = app => app?.get_id()?.replace(/\.desktop$/, '');

// Read from the desktop file as it is now, not from the app's info: the shell keeps an app's info from when it first
// met the app, and replaces it only when its name, icon, command line or another key of the shell's own changes
// (shell-app-system.c, app_is_stale). An X-Vibeos-Keyboard added to a desktop file was not seen until the shell
// restarted. A window-backed app has no desktop file; one whose file is gone keeps the info the shell has.
export function keyboardKey(app) {
    const id = app && !app.is_window_backed() ? app.get_id() : null;
    const info = (id ? GioUnix.DesktopAppInfo.new(id) : null) ?? app?.get_app_info();
    return info instanceof GioUnix.DesktopAppInfo && info.has_key(OVERLAY_KEY) ? info.get_string(OVERLAY_KEY) : null;
}

export function keyboardOverlays(window) {
    const app = windowApp(window);
    return keyboardKey(app) === 'overlay' || keyboardClaimed(appId(app));
}

// An app's claim of the keys was made or ended: with the keys up over one of its windows, the window is placed again,
// as the keyboard would have placed it had it come up now: put back for its claim, fitted once the claim is gone.
export function keyboardClaimChanged(claimed) {
    const keyboard = Main.keyboard._keyboard;
    const window = keyboard?._focusWindow;
    if (!keyboard || !window || !Main.keyboard.visible || Main.overview.visible || appId(windowApp(window)) !== claimed)
        return;
    keyboard._animateWindow(window, !keyboardOverlays(window));
}
