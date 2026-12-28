// ringing-lock.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll as on the 6T. Clocks and the app
// that poses as it are clients of their own (lock-window-client.js), and what reaches their windows is counted by them, from
// taps all over a virtual touchscreen and keys of a virtual keyboard.
//   A  an app that took Clocks' name on the bus, but is another program: its window stays behind the lock screen
//   B  Clocks' window for what rings: over the lock screen, gets the taps, the screen is on and still locked
//   C  Clocks' main window: behind, no tap and no key reaches it
//   D  another app with the ringing window's app id: behind, no tap and no key reaches it
//   E  no overview
//   F  the window closes, as after Stop and Snooze: the lock screen is back, has the key focus and gets the taps
//   G  an alarm during a call and a call while it rings: what is left stays over the lock screen
//   H  an alarm that rings while the screen gets locked: over the lock screen; unlocked: back among the other windows
//   I  the screen off, not locked yet (the lock delay): the alarm locks it, shows and turns the screen on
//   J  Calls quits during a call, then Clocks while it rings: the lock screen is back
//   K  a player's long title, or two notifications of one app, on the lock screen: the taps reach the window
// In B, G and J also the watchdog: its shorter limit is for a call, not for an alarm.
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    ACTIVE, INCOMING, NONE, ask, automation, behind, check, checkWideLockScreen, close, describe, find, lock,
    lockScreenBack, locked, open, over, overlays, pokeEverywhere, setCall, shield, sleep, start, type, unlock, until,
} from './lock-window.js';

const inFront = () => shield()._lockDialogGroup.translation_x === -360 && overlays().translation_x === 0;
const screenOn = () => !shield()._shortLightbox.visible && !shield()._longLightbox.visible;
// the one in front: GNOME Shell Mobile shows one window at a time, and hides the other
const onlyShown = window => over(window) && global.display.focus_window === window &&
    overlays().get_children().every(a => a.meta_window === window || !a.mapped);

// what the shell told its watchdog: a shell that hangs is ended sooner during a call, and only then
let inCall = false;
function watchWatchdog() {
    const original = Shell.util_set_watchdog_in_call;
    Shell.util_set_watchdog_in_call = value => {
        inCall = value;
        original(value);
    };
}

async function cases() {
    watchWatchdog();
    await start('clocks', 'calls', 'poser');
    const clocks = shield()._clocksProcess;
    await until(() => clocks.pid > 0);

    // A
    let ringing = await open('clocks', 'ringing');
    check('A: Clocks\' name, but another program: behind', behind(ringing) && lockScreenBack(),
        `not ${clocks._program}, ${describe()}`);
    await pokeEverywhere();
    check('A: and nothing reaches it', (await ask('clocks', 'Counts')).ringing === 0);
    await close('clocks', 'ringing');

    // B, from here on the stand-in is the program that is asked for
    clocks._program = '/usr/bin/gjs';
    await clocks._loadPid(clocks._owner);
    check('B: the program is known', clocks.runsProgram);
    ringing = await open('clocks', 'ringing');
    check('B: what rings shows over the lock screen', over(ringing), describe());
    check('B: in front, with the screen on', await until(inFront) && screenOn());
    check('B: still locked', locked(), describe());
    await pokeEverywhere();
    const reached = (await ask('clocks', 'Counts')).ringing;
    check('B: the taps reach it', reached > 20, `${reached}`);

    check('B: the watchdog keeps its usual limit', !inCall);

    // C
    const main = await open('clocks', 'main');
    check('C: Clocks\' main window stays behind', behind(main) && over(ringing), describe());
    await type();
    await pokeEverywhere();
    let counts = await ask('clocks', 'Counts');
    check('C: nothing reaches the main window', counts.ringing > reached + 20 && counts.main === 0, JSON.stringify(counts));

    // D
    const poser = await open('poser', 'ringing');
    check('D: another app with the ringing window\'s app id stays behind',
        poser?.get_wm_class() === ringing.get_wm_class() && behind(poser) && over(ringing), `${poser?.get_wm_class()}`);
    await type();
    await pokeEverywhere();
    const atD = (await ask('clocks', 'Counts')).ringing;
    check('D: nothing reaches the other app', atD > counts.ringing + 20 && (await ask('poser', 'Counts')).ringing === 0,
        `${atD}`);

    // E
    Main.overview.show();
    await sleep(600);
    check('E: no overview', !Main.overview.visible && locked(), describe());

    // F
    await close('clocks', 'ringing');
    check('F: the window closed: the lock screen is back', await until(lockScreenBack), describe());
    await pokeEverywhere();
    counts = await ask('clocks', 'Counts');
    check('F: and nothing reaches the windows behind', counts.main === 0 && (await ask('poser', 'Counts')).ringing === 0,
        JSON.stringify(counts));
    check('F: still locked', locked(), describe());
    await close('clocks', 'main');
    await close('poser', 'ringing');
    shield()._dialog._showClock?.();
    await sleep(500);

    // G
    await setCall(ACTIVE);
    let call = await open('calls', 'call');
    ringing = await open('clocks', 'ringing');
    check('G: the watchdog has the limit for a call, also while an alarm rings', inCall);
    check('G: an alarm during a call: in front of the call', onlyShown(ringing) && locked(), describe());
    await close('clocks', 'ringing');
    check('G: stopped: the call is there', await until(() => onlyShown(call)) && inFront() && locked(),
        describe());
    await setCall(NONE);
    await close('calls', 'call');
    check('G: the call ended: the lock screen is back', await until(lockScreenBack), describe());
    check('G: and the watchdog\'s usual limit', !inCall);
    ringing = await open('clocks', 'ringing');
    await setCall(INCOMING);
    call = await open('calls', 'call');
    check('G: a call while it rings: the call in front', onlyShown(call) && locked(), describe());
    await setCall(NONE);
    await close('calls', 'call');
    check('G: no call, but it still rings: the watchdog\'s usual limit', !inCall);
    check('G: the call ended: what rings is there', await until(() => onlyShown(ringing)) && inFront() &&
        locked(), describe());
    await close('clocks', 'ringing');
    check('G: and then the lock screen', await until(lockScreenBack), describe());

    // H
    await unlock();
    ringing = await open('clocks', 'ringing');
    check('H: unlocked, it is a window as any other', behind(ringing) && !shield().locked);
    await lock();
    check('H: locked while it rings: over the lock screen', over(ringing) && locked(), describe());
    await unlock();
    check('H: unlocked again, it is back among the others', find('clocks', 'ringing') === ringing && behind(ringing) &&
        overlays().get_n_children() === 0);
    await close('clocks', 'ringing');

    // K
    await lock();
    await checkWideLockScreen('K', () => open('clocks', 'ringing'), async () => (await ask('clocks', 'Counts')).ringing);
    await close('clocks', 'ringing');
    await unlock();

    // I
    shield().activate(false);
    await until(() => shield().active);
    check('I: the screen is off and not locked', shield().active && !shield().locked);
    ringing = await open('clocks', 'ringing');
    check('I: the alarm locks it and shows, with the screen on', over(ringing) && locked() && screenOn(), describe());

    // J
    await setCall(ACTIVE);
    check('J: a call: the watchdog has its limit', await until(() => inCall));
    await ask('calls', 'Quit').catch(() => {});
    check('J: Calls quit during it: the usual limit again', await until(() => !inCall) && over(ringing), describe());
    await ask('clocks', 'Quit').catch(() => {});
    check('J: Clocks quit: the lock screen is back', await until(lockScreenBack) && clocks.pid === 0, describe());
}

export const {init, run} = automation(cases, () => shield()._clocksProcess);
