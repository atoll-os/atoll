// call-lock.sh's automation script, inside GNOME Shell Mobile started with --mode=atoll as on the 6T. The phone app and
// the app that poses as it are clients of their own (lock-window-client.js), and what reaches their windows is counted by
// them, from taps all over a virtual touchscreen and keys of a virtual keyboard.
//   A  locked, no call: a window with the call window's app id stays behind the lock screen
//   B  an incoming call: its window is over the lock screen, gets the taps, the screen is on and still locked
//   C  meanwhile Calls' main window (dial pad, history) and one more open: behind, no tap and no key reaches them
//   D  another app with the call window's app id: behind, no tap and no key reaches it
//   E  no overview, no app grid, no run dialog, and a notification's action does not run
//   F  the call ends and Calls leaves its window open: the window is gone from the lock screen, which is locked, has the
//      key focus and gets the taps
//   G  a call whose window opens before Calls tells of the call; then the window closes: the lock screen again
//   H  a call that is on while the screen gets locked: over the lock screen; behind it once Calls quits
//   I  the screen off, not locked yet (the lock delay): the call locks it, shows and turns the screen on
//   J  the emergency button: Calls' numbers, not its main window; the call to one of them shows
//   K  unlocked with a call on: the window is back among the others, and the next lock starts clean
//   L  a player's long title, or two notifications of one app, on the lock screen: the taps reach the call window
import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

import {
    ACTIVE, DISCONNECTED, INCOMING, NONE, ask, automation, behind, check, checkWideLockScreen, close,
    describe, find, keys, lock, lockScreenBack, locked, now, open, over, overlays, pokeEverywhere, setCall, shield,
    sleep, start, touch, type, unlock, until,
} from './lock-window.js';

async function cases() {
    await start('calls', 'poser');

    // A
    let call = await open('calls', 'call');
    check('A: no call, the call window stays behind', behind(call) && lockScreenBack(), describe());
    await pokeEverywhere();
    check('A: and nothing reaches it', (await ask('calls', 'Counts')).call === 0);
    await close('calls', 'call');

    // B
    await setCall(INCOMING);
    call = await open('calls', 'call');
    check('B: an incoming call shows over the lock screen', over(call), describe());
    await until(() => shield()._lockDialogGroup.translation_x === -360);
    check('B: in front', overlays().translation_x === 0 && shield()._lockDialogGroup.translation_x === -360);
    check('B: with the screen on', !shield()._shortLightbox.visible && !shield()._longLightbox.visible);
    check('B: still locked', locked(), describe());
    await pokeEverywhere();
    const reached = (await ask('calls', 'Counts')).call;
    check('B: the taps reach it', reached > 20, `${reached}`);

    // C
    await setCall(ACTIVE);
    const main = await open('calls', 'main');
    check('C: Calls\' main window stays behind', behind(main) && over(call), describe());
    await type();
    await pokeEverywhere();
    let counts = await ask('calls', 'Counts');
    check('C: the taps go to the call window, nothing reaches the main window',
        counts.call > reached + 20 && counts.main === 0, JSON.stringify(counts));
    check('C: still locked', locked(), describe());

    // D
    const poser = await open('poser', 'call');
    check('D: another app with the call window\'s app id stays behind',
        poser?.get_wm_class() === call.get_wm_class() && behind(poser) && over(call), `${poser?.get_wm_class()}`);
    await type();
    await pokeEverywhere();
    const atD = (await ask('calls', 'Counts')).call;
    check('D: the taps go to the call window, nothing reaches the other app',
        atD > counts.call + 20 && (await ask('poser', 'Counts')).call === 0, `${atD}`);

    // E
    Main.overview.show();
    await sleep(600);
    check('E: no overview', !Main.overview.visible && !Main.sessionMode.hasOverview);
    for (const chord of [[Clutter.KEY_Super_L], [Clutter.KEY_Super_L, Clutter.KEY_a], [Clutter.KEY_Alt_L, Clutter.KEY_F2]]) {
        chord.forEach(key => keys.notify_keyval(now(), key, Clutter.KeyState.PRESSED));
        await sleep(50);
        chord.reverse().forEach(key => keys.notify_keyval(now(), key, Clutter.KeyState.RELEASED));
        await sleep(400);
    }
    check('E: nor by the keys, and no run dialog', !Main.overview.visible && !Main.runDialog?.visible && locked());
    let ran = 0;
    const source = new MessageTray.Source({title: 'Calls'});
    Main.messageTray.add(source);
    const notification = new MessageTray.Notification({source, title: 'Missed call',
        urgency: MessageTray.Urgency.CRITICAL});
    notification.addAction('Call back', () => ran++);
    notification.connect('activated', () => ran++);
    source.addNotification(notification);
    await sleep(1000);
    await pokeEverywhere();
    check('E: a notification\'s action does not run', ran === 0 && locked(), `${ran}, ${describe()}`);
    source.destroy();

    // F
    const before = (await ask('calls', 'Counts')).call;
    await setCall(DISCONNECTED);
    await sleep(1000);
    check('F: the call ended, its window is open: the lock screen is back', !!find('calls', 'call') && lockScreenBack(),
        `${describe()}, ${shield()._lockDialogGroup.translation_x}, ${global.stage.key_focus}`);
    await pokeEverywhere();
    counts = {...await ask('calls', 'Counts'), poser: (await ask('poser', 'Counts')).call};
    check('F: and nothing reaches any window', counts.call === before && counts.main === 0 && counts.poser === 0,
        JSON.stringify(counts));
    check('F: still locked', locked(), describe());
    await setCall(NONE);
    await close('calls', 'call');
    await close('calls', 'main');
    await close('poser', 'call');
    shield()._dialog._showClock?.();
    await sleep(500);

    // G
    call = await open('calls', 'call');
    check('G: the window before the call: behind', behind(call));
    await setCall(INCOMING);
    check('G: over the lock screen with it', await until(() => over(call)), describe());
    await close('calls', 'call');
    check('G: the window closed: the lock screen is back', await until(lockScreenBack), describe());
    await setCall(NONE);

    // H, K
    await unlock();
    await setCall(ACTIVE);
    call = await open('calls', 'call');
    await lock();
    check('H: an ongoing call shows when the screen gets locked', over(call) && locked(), describe());
    await unlock();
    check('K: unlocked, the window is back among the others', !!find('calls', 'call') &&
        behind(call) && overlays().get_n_children() === 0);
    await setCall(NONE);
    await lock();
    check('K: the next lock starts on the lock screen', lockScreenBack() && behind(call), describe());
    await close('calls', 'call');

    // L
    await setCall(ACTIVE);
    await checkWideLockScreen('L', () => open('calls', 'call'), async () => (await ask('calls', 'Counts')).call);
    await setCall(NONE);
    await close('calls', 'call');

    // I
    await unlock();
    shield().activate(false);
    await until(() => shield().active);
    check('I: the screen is off and not locked', shield().active && !shield().locked);
    await setCall(INCOMING);
    call = await open('calls', 'call');
    check('I: the call locks it and shows', over(call) && locked(), describe());
    check('I: and turns the screen on', !shield()._shortLightbox.visible && !shield()._longLightbox.visible);
    await setCall(NONE);
    await close('calls', 'call');

    // J
    shield()._dialog.activate();
    await until(() => shield()._dialog._emergencyButton?.mapped);
    await sleep(800);
    shield()._dialog._emergencyButton.emit('clicked', 1);
    await sleep(1500);
    check('J: the emergency button does not open Calls\' main window', !find('calls', 'main') &&
        overlays().get_n_children() === 0, describe());
    const button = shield()._dialog._emergencyCallDialog?._numbers.get_first_child();
    check('J: it lists the emergency numbers', !!button?.mapped && button.label.startsWith('112'), `${button?.label}`);
    if (button) {
        const [x, y] = button.get_transformed_position();
        const [w, h] = button.get_transformed_size();
        touch.notify_touch_down(now(), 0, x + w / 2, y + h / 2);
        await sleep(50);
        touch.notify_touch_up(now(), 0);
    }
    await until(() => over(find('calls', 'call')));
    await sleep(800);
    check('J: a tap on one calls it, and the call shows', (await ask('calls', 'Dialed')).join() === '112' &&
        over(find('calls', 'call')) && locked(), describe());
    check('J: the dialog is gone', !shield()._dialog._emergencyCallDialog);
}

export const {init, run} = automation(cases);
