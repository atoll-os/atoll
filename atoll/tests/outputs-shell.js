// outputs-shell.sh's automation script, inside a headless GNOME Shell in the atoll mode with a sound card that has a
// loudspeaker, headphones, a headset on the loudspeaker's sink and an earpiece for calls, and made-up Bluetooth devices.
//   A  the slider's list: the phone's outputs by short names, not the earpiece or a role's sink; the one in use is checked
//   B  a tap on the arrow opens it, a tap on an output: the sound that plays goes there, the slider has that output's
//      volume, the shade stays open; and back
//   C  headphones nothing is plugged into are not there; with one output there is no arrow, and the slider is as long as
//      any other
//   D  a call: no arrow, and an open list closes
//   E  the arrow is 48 px to a finger, reaches nothing else and moves nothing; also from right to left and with text at
//      150 %, where no name is cut
//   F  names; which two outputs are one Bluetooth device's
//      for callpause.js, which outputs only the one who wears them hears; and P: the one in use, as the shell has it
//   G  Bluetooth: a headset for music and calls is there once, by its name, in either profile; a device for calls alone is
//      there; two headsets of the same name are two
//   H  the extension off: GNOME's own list and arrow
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {QuickSlider} from 'resource:///org/gnome/shell/ui/quickSettings.js';
import {getMixerControl} from 'resource:///org/gnome/shell/ui/status/volume.js';

const say = (...a) => console.log(['TEST', ...a].join(' '));
let failures = 0;
function check(name, ok, detail = '') {
    say(ok ? 'PASS' : 'FAIL', name, detail);
    if (!ok)
        failures++;
}
const sleep = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));
async function until(cond, ms = 8000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
        if (cond())
            return true;
        await sleep(50);
    }
    return cond();
}
const bin = GLib.getenv('ATOLL_TEST_BIN');
const MEDIA = 'input.loopback.sink.role.multimedia';
const command = (...argv) => new Promise(resolve => {
    const p = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
    p.communicate_utf8_async(null, null, (_p, res) => resolve(p.communicate_utf8_finish(res)[1].trim()));
});
const card = line => command('sh', '-c', `echo "${line}" > "${bin}/../fifo"`);

const extension = () => Main.extensionManager.lookup('shell@atoll');
const part = name => {
    const {_parts: parts, _running: running} = extension().stateObj;
    return parts[running.indexOf(name)];
};
const slider = () => Main.panel.statusArea.quickSettings._volumeOutput._output;
const arrow = () => slider()._menuButton;
const items = () => [...slider()._deviceItems.values()].filter(i => i.visible);
const item = name => items().find(i => i.label.text === name);
const names = () => items().map(i => i.label.text).sort().join(', ');
const isChecked = i => i._ornamentIcon.icon_name === 'ornament-check-symbolic';
const checked = () => items().filter(isChecked).map(i => i.label.text).join(', ');
const is = (list, active) => names() === list && (active === undefined || checked() === active);
const found = () => `${names()}; checked: ${checked()}`;

// what plays into the sink NAME, by PipeWire's links
async function feeds(name) {
    let to = '';
    const from = [];
    for (const line of (await command('pw-link', '-l')).split('\n')) {
        if (!/^\s/.test(line))
            to = line.split(':')[0];
        else if (to === name && line.includes('|<-'))
            from.push(line);
    }
    return from.length;
}

async function test() {
    // Debian's shell has the extension off while it is locked, Atoll's has it on
    Main.screenShield.deactivate(false);
    await until(() => !Main.screenShield.locked && Main.sessionMode.currentMode === 'atoll' && part('outputs')?.part, 30000);
    const mixer = getMixerControl();
    await until(() => mixer.get_sinks().length >= 5);
    await command('pactl', 'set-default-sink', 'speaker');
    await until(() => is('Headphones, Headset, Speaker', 'Speaker'));
    check('A the phone\'s outputs by their ports, not the earpiece or a role', is('Headphones, Headset, Speaker'), found());
    check('A GNOME has the earpiece', [...slider()._deviceItems.keys()]
        .some(id => mixer.lookup_output_id(id)?.description === 'Earpiece'));
    check('A the one in use is checked', checked() === 'Speaker', checked());
    check('A an arrow', slider().menuEnabled && arrow().visible);
    const icons = ['Speaker', 'Headphones', 'Headset'].map(n => item(n)?._icon.icon_name).join(' ');
    check('A an icon each', icons === 'audio-speakers-symbolic audio-headphones-symbolic audio-headset-symbolic', icons);
    if (failures)
        return;

    const {menu} = Main.panel.statusArea.quickSettings;
    const finger = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    menu.open(false);
    if (part('shadecollapse')?.active)      // GNOME Shell Mobile; Debian's shade is always whole
        part('shadecollapse').expand();
    await sleep(800);
    const place = actor => {
        const [x, y] = actor.get_transformed_position();
        const [w, h] = actor.get_transformed_size();
        return {x, y, w, h, right: x + w, bottom: y + h, middle: [x + w / 2, y + h / 2]};
    };
    const tap = async (x, y) => {
        finger.notify_touch_down(GLib.get_monotonic_time(), 0, x, y);
        await sleep(60);
        finger.notify_touch_up(GLib.get_monotonic_time(), 0);
    };
    const list = slider().menu;
    const close = async () => {
        list.close({animate: false});
        await until(() => !list.actor.visible);
    };
    const open = async () => {
        await tap(...place(arrow()).middle);
        await until(() => list.isOpen);
        await sleep(500);
    };
    const choose = async name => {
        await open();
        await tap(...place(item(name)).middle);
        await until(() => checked() === name && !list.isOpen);
        await sleep(500);
    };
    const plays = async (there, notThere) => {
        for (let i = 0; i < 50 && !(await feeds(there) && !await feeds(notThere)); i++)
            await sleep(100);
        return await feeds(there) > 0 && await feeds(notThere) === 0;
    };

    const music = Gio.Subprocess.new(['pw-cat', '--playback', '--raw', '--rate', '48000', '--channels', '1', '--format', 's16',
        '--media-role', 'Music', '/dev/zero'], Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
    check('B music plays on the loudspeaker', await plays('speaker', 'headphones'));
    // callpause.js asks, and is told of a change
    const output = part('callpause').output;
    const heard = () => output.now;
    let told = null;
    output.onChanged(() => (told = output.now));
    check('P the loudspeaker is everybody\'s', heard() === 'inside', heard());
    await open();
    check('B a tap on the arrow opens the list', list.isOpen && list._headerTitle.text === 'Sound Output', list._headerTitle.text);
    await close();
    await choose('Headphones');
    check('B a tap on an output: it plays there', await plays('headphones', 'speaker'), found());
    check('P the headphones are the person\'s own', await until(() => heard() === 'outside'), heard());
    await until(() => slider().stream?.name === 'headphones');
    check('B the slider has its volume', slider().stream?.name === 'headphones', slider().stream?.name);
    check('B the list closes, the shade stays open', !list.isOpen && menu.isOpen);
    await choose('Speaker');
    await until(() => slider().stream?.name === MEDIA);
    check('B and back, with media\'s volume', await plays('speaker', 'headphones') && slider().stream?.name === MEDIA,
        `${checked()}, ${slider().stream?.name}`);
    await choose('Headset');
    check('B another port of the same sink', checked() === 'Headset', checked());
    await choose('Speaker');
    const state = name => item(name).get_accessible().ref_state_set().contains_state(Atk.StateType.CHECKED);
    check('B a screen reader hears which one is checked', state('Speaker') && !state('Headphones'));

    // a tap at each corner of the 48 px, and one just before them
    const corners = async rtl => {
        const {x, right, middle: [, y]} = place(arrow());
        const [from, to] = rtl ? [x + 1, x + 47] : [right - 47, right - 1];
        const missed = [];
        for (const at of [[from, y - 23], [to, y - 23], [from, y + 23], [to, y + 23]]) {
            await tap(...at);
            if (!await until(() => list.isOpen, 600))
                missed.push(at.map(Math.round).join());
            await close();
        }
        return missed.join(' ');
    };
    const grid = () => menu._grid.get_children().filter(c => c.visible && c !== slider())
        .map(c => place(c)).map(({x, y, w, h}) => [x, y, w, h].map(Math.round).join()).join(' ');
    const withArrow = grid();
    // the other actors a finger can hit
    const others = () => [slider().slider, slider()._iconButton, ...menu._grid.get_children().filter(c => c.visible && c !== slider() && c.reactive)];
    const apart = () => {
        const target = place(part('outputs').part._target);
        return others().every(other => {
            const {x, y, right, bottom} = place(other);
            return right <= target.x + 0.5 || x >= target.right - 0.5 || bottom <= target.y + 0.5 || y >= target.bottom - 0.5;
        });
    };
    let missed = await corners(false);
    check('E the arrow is 48 px to a finger', missed === '', missed);
    check('E it covers nothing else', apart());
    slider().set_text_direction(Clutter.TextDirection.RTL);
    await sleep(300);
    check('E from right to left it is on the left', place(arrow()).x < place(slider().slider).x);
    missed = await corners(true);
    check('E and 48 px there', missed === '' && apart(), missed);
    slider().set_text_direction(Clutter.TextDirection.LTR);
    const look = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    look.set_double('text-scaling-factor', 1.5);
    await sleep(800);
    missed = await corners(false);
    check('E text at 150 %: 48 px', missed === '' && apart(), missed);
    await open();
    const whole = () => [...items().map(i => i.label), list._headerTitle].every(l =>
        !l.clutter_text.get_layout().is_ellipsized() && place(l).x >= 0 && place(l).right <= global.stage.width);
    check('E and no name is cut or outside the screen', whole());
    await close();
    look.reset('text-scaling-factor');
    await sleep(500);

    await card('available 2 0');
    await until(() => is('Headphones, Speaker'));
    check('C nothing plugged in: not in the list', is('Headphones, Speaker'), found());
    await card('available 1 0');
    await until(() => !slider().menuEnabled);
    await sleep(300);
    check('C one output: no arrow', !slider().menuEnabled && !arrow().visible && is('Speaker'), found());
    const other = new QuickSlider({icon_name: 'display-brightness-symbolic', icon_reactive: true});
    menu.addItem(other, 2);
    await sleep(300);
    const [own, their] = [slider(), other].map(s => place(s.slider));
    check('C the slider is as long as another one', own.w === their.w && own.w > 0, `${own.w}, ${their.w}`);
    other.destroy();
    await sleep(300);
    check('C and nothing else moved', grid() === withArrow && withArrow !== '', `${grid()} / ${withArrow}`);
    await card('available 1 1');
    await until(() => slider().menuEnabled);
    check('C plugged in: they are back', is('Headphones, Speaker') && arrow().visible, found());

    // ModemManager's call, on the test's own system bus
    const MM = 'org.freedesktop.ModemManager1', path = `/${MM.replaceAll('.', '/')}`;
    let owned = false;
    const owner = Gio.bus_own_name_on_connection(Gio.DBus.system, MM, Gio.BusNameOwnerFlags.NONE, () => (owned = true), null);
    await until(() => owned);
    await sleep(300);
    const signal = (name, type, value) => Gio.DBus.system.emit_signal(null, path, 'org.freedesktop.DBus.ObjectManager', name,
        new GLib.Variant(type, value));
    await open();
    signal('InterfacesAdded', '(oa{sa{sv}})', [`${path}/Call/0`, {[`${MM}.Call`]: {State: new GLib.Variant('i', 4)}}]);
    await until(() => !slider().menuEnabled);
    check('D a call: no arrow, the open list closes', !arrow().visible && !list.isOpen);
    signal('InterfacesRemoved', '(oas)', [`${path}/Call/0`, [`${MM}.Call`]]);
    await until(() => slider().menuEnabled);
    check('D afterwards it is back', arrow().visible && is('Headphones, Speaker'), found());
    Gio.bus_unown_name(owner);

    const {handsfreePairs, outputNames, outputPlace} = await import(`file://${extension().path}/outputs.js`);
    const phone = {description: 'Speaker', origin: 'Built-in Audio', sink: 'alsa_output.platform-sound.HiFi__Speaker__sink'};
    const head = {port: 'headset-output', description: 'Headphones', origin: 'My Headset', sink: 'bluez_output.x.1'};
    const usb = description => ({description, origin: 'USB Audio', sink: 'alsa_output.usb-x'});
    const called = (...devices) => outputNames(devices, s => s.toUpperCase()).join(', ');
    const named = (what, devices, expected) => check(`F ${what}`, called(...devices) === expected, called(...devices));
    named('the phone\'s by its port, a headset by its name', [phone, head], 'SPEAKER, My Headset');
    named('also while it has no sink', [{...head, sink: null}], 'My Headset');
    named('two of one device', [phone, usb('Headphones'), usb('Line Out')],
        'SPEAKER, HEADPHONES – USB Audio, Line Out – USB Audio');
    named('two of the same name and kind', [head, phone, head], 'My Headset (1), SPEAKER, My Headset (2)');
    for (const [place, ...outputs] of [
        ['outside', ['headset-output', 'Headset', 'bluez_output.x.1'], ['headset-hf-output', 'Handsfree', 'sink-x'],
            ['speaker-output', 'Speaker', 'bluez_output.x.1'], [undefined, undefined, 'bluez_output.x.1'],
            ['analog-output-speaker', 'Speakers', 'alsa_output.usb-x'], ['[Out] Headphones', 'Headphones', 'alsa_output.x'],
            ['[Out] Headset', 'Headset', 'alsa_output.x'], ['analog-output-headphones', 'Kopfhörer', 'alsa_output.pci-x'],
            ['analog-output-lineout', 'Line Out', 'alsa_output.pci-x'], ['hdmi-output-0', 'HDMI', 'alsa_output.pci-x']],
        ['inside', ['[Out] Speaker', 'Speaker', 'alsa_output.x'], ['analog-output-speaker', 'Speakers', 'alsa_output.pci-x'],
            [undefined, undefined, 'alsa_output.x']],
        ['unknown', ['[Out] Earpiece', 'Earpiece', 'alsa_output.x'], ['[Out] Handset', 'Handset', 'alsa_output.x'],
            [undefined, undefined, 'auto_null'], [undefined, undefined, undefined], [undefined, undefined, MEDIA]],
    ]) {
        const wrong = outputs.filter(([port, description, sink]) => outputPlace({port, description, sink}) !== place);
        check(`F ${place}`, !wrong.length, JSON.stringify(wrong));
    }
    const pairs = (...ports) => JSON.stringify([...handsfreePairs(ports.map(([id, port, origin = 'X']) => ({id, port, origin})))]);
    const paired = (what, ports, expected) => check(`F ${what}`, pairs(...ports) === JSON.stringify(expected), pairs(...ports));
    paired('a headset\'s two', [[1, 'headset-output'], [2, 'headset-hf-output']], [[2, 1]]);
    paired('calls connected first', [[1, 'headset-hf-output'], [2, 'headset-output']], [[1, 2]]);
    paired('calls alone', [[1, 'car-hf-output'], [2, '[Out] Speaker']], []);
    paired('two devices', [[1, 'headset-output'], [2, 'headset-hf-output', 'Y']], []);
    paired('one name, one of them for calls alone',
        [[1, 'headset-hf-output'], [2, 'headset-output'], [3, 'headset-hf-output']], [[3, 2]]);
    paired('a pair of LE Audio earbuds', [[1, 'headset-set-output'], [2, 'headset-hf-output']], [[2, 1]]);

    const connect = async (name, kind, description) => {
        const process = Gio.Subprocess.new([`${bin}/card`, name, kind, description],
            Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_SILENCE);
        for (let i = 0; i < 50 && !(await command('pactl', 'list', 'short', 'cards')).includes(name); i++)
            await sleep(100);
        await command(`${bin}/sink`, `sink-${name}`, '0', '800', name);
        return async line => {
            if (line) {
                process.get_stdin_pipe().write_all(`${line}\n`, null);
            } else {
                await command('pw-cli', 'destroy', `sink-${name}`);
                process.force_exit();
            }
        };
    };
    await card('available 1 0');
    await until(() => is('Speaker'));
    const headset = await connect('bluez_card.a', 'headset', 'My Headset');
    await until(() => is('My Headset, Speaker', 'Speaker'));
    check('G GNOME has it twice', [...slider()._deviceItems.keys()]
        .filter(id => mixer.lookup_output_id(id)?.origin === 'My Headset').length === 2);
    check('G a headset for music and calls: once, by its name', is('My Headset, Speaker', 'Speaker') && arrow().visible, found());
    await choose('My Headset');
    check('G chosen: it plays there', await plays('sink-bluez_card.a', 'speaker') && is('My Headset, Speaker', 'My Headset'), found());
    const port = () => mixer.get_default_sink()?.get_port()?.port;
    await headset('profile 1');
    await until(() => port() === 'headset-hf-output');
    check('P a Bluetooth headset, for calls too', heard() === 'outside' && told === 'outside', `${heard()} ${told}`);
    await sleep(300);
    check('G in the profile for calls it is the same one', port() === 'headset-hf-output' &&
        is('My Headset, Speaker', 'My Headset'), `${port()}: ${found()}`);
    await open();
    await tap(...place(item('My Headset')).middle);
    await until(() => port() === 'headset-output');
    check('G chosen there: back to music\'s profile', port() === 'headset-output' && checked() === 'My Headset', port());
    await sleep(500);
    await choose('Speaker');
    music.force_exit();
    const car = await connect('bluez_card.b', 'handsfree', 'Old Car');
    await until(() => is('My Headset, Old Car, Speaker'));
    check('G a device for calls alone is there', is('My Headset, Old Car, Speaker'), found());
    await choose('Old Car');
    check('G and can be chosen', mixer.get_default_sink()?.name === 'sink-bluez_card.b', mixer.get_default_sink()?.name);
    await car('');
    await until(() => is('My Headset, Speaker'));
    const second = await connect('bluez_card.c', 'headset', 'My Headset');
    await until(() => is('My Headset (1), My Headset (2), Speaker'));
    check('G two of the same name are two', is('My Headset (1), My Headset (2), Speaker'), found());
    const chosen = [];
    for (const name of ['My Headset (1)', 'My Headset (2)', 'My Headset (1)']) {
        // eslint-disable-next-line no-await-in-loop
        await choose(name);
        chosen.push(mixer.get_default_sink()?.name);
    }
    check('G and each its own', chosen.join() === 'sink-bluez_card.a,sink-bluez_card.c,sink-bluez_card.a', chosen.join());
    await second('');
    await headset('');
    await until(() => is('Speaker', 'Speaker'));
    check('P the headset gone: the loudspeaker', await until(() => told === 'inside') && heard() === 'inside', `${heard()} ${told}`);
    check('G both gone: no arrow', is('Speaker', 'Speaker') && !arrow().visible, found());

    menu.close(false);
    const left = slider();
    const inBox = arrow().get_parent().get_n_children();
    await Main.extensionManager.disableExtension('shell@atoll');
    await until(() => left.menuEnabled);
    check('H off: GNOME\'s own list and arrow', left.menuEnabled &&
        !['_sync', '_setActiveDevice'].some(name => Object.hasOwn(left, name)) &&
        items().some(i => i.label.text === 'Earpiece') && items().length === left._deviceItems.size, names());
    check('H and nothing left in the slider', arrow().get_parent().get_n_children() === inBox - 1 &&
        arrow().child.get_children().every(c => !c.reactive));
}

let started = false;
export function init() {
    // a busy shell can complete its startup before this script is imported; run() then runs from here
    if (!Main.layoutManager._startingUp) {
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            run();
            return GLib.SOURCE_REMOVE;
        });
    }
}

export async function run() {
    if (started)
        return;
    started = true;
    try {
        await test();
    } catch (e) {
        logError(e);
        failures++;
    }
    say(failures ? `${failures} FAILED` : 'ALL PASSED');
    Meta.exit(failures ? Meta.ExitCode.ERROR : Meta.ExitCode.SUCCESS);
}
