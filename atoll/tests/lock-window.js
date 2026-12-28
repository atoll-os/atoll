// What call-lock.js and ringing-lock.js share: the stand-ins (lock-window-client.js) and their windows, the taps all over a
// virtual touchscreen and the keys of a virtual keyboard, the state of the lock screen, and the run in GNOME Shell Mobile.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

export const DIR = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
export const say = (...a) => console.log(['TEST', ...a].join(' '));
let failures = 0;
export function check(name, ok, detail = '') {
    say(ok ? 'PASS' : 'FAIL', name, detail);
    if (!ok)
        failures++;
}
export const sleep = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));
export async function until(test, ms = 5000) {
    for (let waited = 0; !test() && waited < ms; waited += 50)
        await sleep(50);
    return !!test();
}

// the states of a call, see org.gnome.Calls.Call
export const [INCOMING, ACTIVE, DISCONNECTED, NONE] = [5, 1, 7, 0];
export const shield = () => Main.screenShield;
export const overlays = () => global.compositor.get_overlay_window_group();
const NAMES = {calls: 'org.gnome.Calls', clocks: 'org.gnome.clocks', poser: 'org.atollos.Test.Poser'};
export function ask(client, method, signature = null, ...args) {
    return new Promise((resolve, reject) => Gio.DBus.session.call(NAMES[client], '/test', 'org.atollos.Test.Client',
        method, signature ? new GLib.Variant(signature, args) : null, null, Gio.DBusCallFlags.NONE, -1, null, (c, res) => {
            try {
                resolve(c.call_finish(res).deepUnpack()[0]);
            } catch (e) {
                reject(e);
            }
        }));
}
// starts the stand-ins and waits until they own their names
export async function start(...clients) {
    for (const client of clients)
        Gio.Subprocess.new(['gjs', '-m', `${DIR}/lock-window-client.js`, client], Gio.SubprocessFlags.NONE);
    for (const client of clients)
        await until(() => Gio.DBus.session.call_sync('org.freedesktop.DBus', '/', 'org.freedesktop.DBus',
            'NameHasOwner', new GLib.Variant('(s)', [NAMES[client]]), null, 0, -1, null).deepUnpack()[0], 20000);
    await sleep(500);
}
export const setCall = state => ask('calls', 'SetCall', '(u)', state);
export const find = (client, name) => global.get_window_actors().map(a => a.meta_window)
    .find(w => w.title === `${client} ${name}`);
export const over = window => window?.get_compositor_private()?.get_parent() === overlays() &&
    window.get_compositor_private().mapped;
export const behind = window => window?.get_compositor_private()?.get_parent() === global.window_group;
// a client's first window may take a while from its creation to its first frame
const mapped = new WeakSet();
global.window_manager.connect('map', (wm, actor) => mapped.add(actor.meta_window));
export async function open(client, name) {
    await ask(client, 'Show', '(s)', name);
    await until(() => find(client, name) && mapped.has(find(client, name)));
    await sleep(600);
    return find(client, name);
}
export async function close(client, name) {
    await ask(client, 'Hide', '(s)', name);
    await until(() => !find(client, name));
    await sleep(600);
}

const seat = () => global.stage.context.get_backend().get_default_seat();
export let touch = null, keys = null;
export const now = () => GLib.get_monotonic_time();
// a tap in every 60x60 square of the screen below the top bar (whose menu would take the rest), and a few keys
// unless TYPING is false
export async function pokeEverywhere(typing = true) {
    touch ??= seat().create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    keys ??= seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const {width, height} = Main.layoutManager.primaryMonitor;
    for (let y = Main.layoutManager.panelBox.height + 20; y < height; y += 60) {
        for (let x = 30; x < width; x += 60) {
            touch.notify_touch_down(now(), 0, x, y);
            await sleep(10);
            touch.notify_touch_up(now(), 0);
            await sleep(5);
        }
    }
    if (typing)
        await type();
}
export async function type() {
    for (const key of [Clutter.KEY_1, Clutter.KEY_Tab, Clutter.KEY_a]) {
        keys.notify_keyval(now(), key, Clutter.KeyState.PRESSED);
        keys.notify_keyval(now(), key, Clutter.KeyState.RELEASED);
        await sleep(30);
    }
    await sleep(200);
}
export const locked = () => shield().locked && Main.sessionMode.currentMode === 'unlock-dialog' &&
    shield().actor.visible && shield()._dialog !== null;
export const describe = () => `locked ${shield().locked}, ${Main.sessionMode.currentMode}, overlays ${overlays().get_n_children()}`;
// the lock screen itself is in front, and typing goes to it
export const lockScreenBack = () => locked() && overlays().get_n_children() === 0 &&
    shield()._lockDialogGroup.translation_x === 0 && !!global.stage.key_focus &&
    shield().actor.contains(global.stage.key_focus);

export async function lock() {
    shield().lock(false);
    await until(locked);
    shield()._wakeUpScreen();
    await sleep(500);
}
export async function unlock() {
    shield().deactivate(false);
    await until(() => !shield().locked && !shield().active);
    await sleep(500);
}

// What the lock screen can have on it that would like to be far wider than the screen, as [what, put it there]. Putting it
// there gives what takes it away again
const LONG = 'A Title That Is a Good Deal Longer Than the Screen of a Phone Is Wide, Part 2 of 3';
let player = null;
async function playLongTitle() {
    if (!player) {
        const put = (xml, object) => {
            const wrapped = Gio.DBusExportedObject.wrapJSObject(xml, object);
            wrapped.export(Gio.DBus.session, '/org/mpris/MediaPlayer2');
            return wrapped;
        };
        // kept from GJS's garbage collection
        player = [put(`<node><interface name="org.mpris.MediaPlayer2"><method name="Raise"/>
            <property name="CanRaise" type="b" access="read"/><property name="Identity" type="s" access="read"/>
            <property name="DesktopEntry" type="s" access="read"/></interface></node>`,
        {CanRaise: false, Identity: 'Player', DesktopEntry: 'player'}),
        put(`<node><interface name="org.mpris.MediaPlayer2.Player"><method name="PlayPause"/><method name="Next"/>
            <method name="Previous"/><property name="CanGoNext" type="b" access="read"/>
            <property name="CanGoPrevious" type="b" access="read"/><property name="CanPlay" type="b" access="read"/>
            <property name="PlaybackStatus" type="s" access="read"/><property name="Metadata" type="a{sv}" access="read"/>
            </interface></node>`,
        {CanGoNext: true, CanGoPrevious: true, CanPlay: true, PlaybackStatus: 'Paused', Metadata: {
            'mpris:trackid': new GLib.Variant('o', '/track'), 'xesam:title': new GLib.Variant('s', LONG),
            'xesam:artist': new GLib.Variant('as', ['Somebody'])}})];
    }
    const id = Gio.bus_own_name_on_connection(Gio.DBus.session, 'org.mpris.MediaPlayer2.test',
        Gio.BusNameOwnerFlags.NONE, null, null);
    const shown = () => shield()._dialog._notificationsBox._messageView.messages
        .some(m => m.has_style_class_name('media-message'));
    await until(shown);
    return async () => {
        Gio.bus_unown_name(id);
        await until(() => !shown());
    };
}
// one alone does not ask for its width, from the second one of the same app on they do
function notifyTwice() {
    const source = new MessageTray.Source({title: 'Messages'});
    Main.messageTray.add(source);
    for (const body of ['one', 'two'])
        source.addNotification(new MessageTray.Notification({source, title: LONG, body}));
    return () => source.destroy();
}
const child = params => () => {
    const actor = new Clutter.Actor({height: 10, ...params});
    shield()._dialog._clock.add_child(actor);
    return () => actor.destroy();
};
const WIDE = [
    ["a player's long title", playLongTitle],
    ['two notifications of an app, with long titles', notifyTwice],
    ['anything that would like to be 2000 px wide', child({min_width: 0, natural_width: 2000})],
    ['anything that is at least 500 px wide', child({min_width: 500, natural_width: 500})],
];

// The window over the lock screen gets every tap, also with a long title of a song or podcast, or two notifications of one
// app, on the lock screen: they made its dialog wider than the screen, so that it lay unseen over the window beside it and
// took its taps. A swipe from the edge brings the dialog back over the window, and one the other way the window; the taps
// go to the one in front.
// OPEN opens the window; COUNT gives the taps it got
export async function checkWideLockScreen(letter, openWindow, count) {
    if (GLib.getenv('WIDE_LOCK_SCREEN') === '0') {
        say(`skipped: ${letter}, this shell is older than its fix`);
        return;
    }
    touch ??= seat().create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    const {width} = Main.layoutManager.primaryMonitor;
    const group = shield()._lockDialogGroup;
    // not in the middle: the window has an entry there, and the on-screen keyboard would come up
    const places = [[60, 150], [300, 150], [60, 702], [180, 702], [300, 702]];
    const taps = async () => {
        const before = await count();
        for (const [x, y] of places) {
            touch.notify_touch_down(now(), 0, x, y);
            await sleep(50);
            touch.notify_touch_up(now(), 0);
            await sleep(100);
        }
        await sleep(200);
        return await count() - before;
    };
    const swipe = async (from, to) => {
        touch.notify_touch_down(now(), 0, from, 600);
        for (let i = 1; i <= 15; i++) {
            await sleep(16);
            touch.notify_touch_motion(now(), 0, from + (to - from) * i / 15, 600);
        }
        touch.notify_touch_up(now(), 0);
        await sleep(700);
    };
    const window = await openWindow();
    await until(() => over(window) && group.translation_x === -width);
    for (const [what, put] of WIDE) {
        const remove = await put();
        await sleep(500);
        const box = shield()._dialog.get_allocation_box();
        check(`${letter}: ${what}: the lock screen's dialog is as wide as the screen`, box.get_width() === width,
            `${box.get_width()}`);
        let got = await taps();
        check(`${letter}: ${what}: every tap reaches the window`, got === places.length, `${got} of ${places.length}`);
        await swipe(5, 320);
        got = await taps();
        check(`${letter}: ${what}: swiped back over the window, the lock screen gets them`,
            group.translation_x === 0 && got === 0 && locked(), `${got}, at ${group.translation_x}`);
        shield()._dialog.cancel();
        await sleep(500);
        await swipe(340, 30);
        got = await taps();
        check(`${letter}: ${what}: swiped to the window again, every tap reaches it`,
            group.translation_x === -width && got === places.length, `${got}, at ${group.translation_x}`);
        await remove();
        await sleep(300);
    }
}

// what an automation script exports, `export const {init, run} = automation(cases)`: CASES once the shell is up on its lock
// screen. SUPPORTED says whether this shell has what they test
export function automation(cases, supported = () => true) {
    let started = false;
    function init() {
        if (!Main.layoutManager._startingUp) {
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                run().catch(e => {
                    logError(e);
                    Meta.exit(Meta.ExitCode.ERROR);
                });
                return GLib.SOURCE_REMOVE;
            });
        }
        GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 120, () => {
            if (!started) {
                say('FAIL', 'the startup never completed');
                Meta.exit(Meta.ExitCode.ERROR);
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    async function run() {
        if (started)
            return;
        started = true;
        await until(() => shield()?.locked && shield().lockScreenShown, 30000);
        if (!shield()?._overlayWindowGroup || !supported()) {
            say('SKIP');
            Meta.exit(Meta.ExitCode.SUCCESS);
            return;
        }
        shield()._wakeUpScreen();
        await sleep(1000);
        await cases().catch(e => {
            failures++;
            say('FAIL', `${e}`, e.stack);
        });
        say(failures ? `${failures} FAILED` : 'ALL PASSED');
        Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
    }
    return {init, run};
}
