// outputs-shell.sh's automation script, inside a headless GNOME Shell in the atoll mode with a sound card that has a
// loudspeaker, headphones, a headset on the loudspeaker's sink and an earpiece for calls.
//   A  a button for each output, not for the earpiece or a role's sink; the one in use is checked; no arrow at the slider
//   B  a tap: the sound that plays goes there, the button is checked, the slider has that output's volume; and back
//   C  an output nothing is plugged into has no button; with one output there is no row
//   D  in a call there is no row
//   E  48 px high, inside the screen and no name cut, also with text at 150 %; right to left; icons; what a screen
//      reader says
//   F  names
//   G  the extension off: GNOME's own list and arrow
//   H  started before the shell puts the slider into the grid: the row comes with the slider, once; ended before that,
//      nothing is left
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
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
const outputs = () => {
    const {_parts: parts, _running: running} = extension().stateObj;
    return parts[running.indexOf('outputs')]?.part;
};
const slider = () => Main.panel.statusArea.quickSettings._volumeOutput._output;
const buttons = () => outputs()?.row?.visible ? outputs().row.get_children() : [];
const names = () => buttons().map(b => b.accessible_name).sort().join(', ');
const checked = () => buttons().filter(b => b.checked).map(b => b.accessible_name).join(', ');
const button = name => buttons().find(b => b.accessible_name === name);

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
    await until(() => !Main.screenShield.locked && Main.sessionMode.currentMode === 'atoll' && outputs(), 30000);
    const mixer = getMixerControl();
    await until(() => mixer.get_sinks().length >= 5);
    await command('pactl', 'set-default-sink', 'speaker');
    await until(() => names() === 'Headphones, Headset, Speaker' && checked() === 'Speaker');
    check('A a button for each output, not for the earpiece or a role', names() === 'Headphones, Headset, Speaker', names());
    check('A the slider\'s own list has the earpiece', [...slider()._deviceItems.keys()]
        .some(id => mixer.lookup_output_id(id)?.description === 'Earpiece'));
    check('A the one in use is checked', checked() === 'Speaker', checked());
    check('A no arrow at the slider, the row right under it', !slider().menuEnabled &&
        outputs().row.get_previous_sibling() === slider());
    if (failures)
        return;

    const {menu} = Main.panel.statusArea.quickSettings;
    const finger = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE);
    const show = async () => {
        menu.open(false);
        const {_parts: parts, _running: running} = extension().stateObj;
        const shade = parts[running.indexOf('shadecollapse')];
        if (shade?.active)      // GNOME Shell Mobile; Debian's shade is always whole
            shade.expand();
        await sleep(800);
    };
    const tap = async actor => {
        const [x, y] = actor.get_transformed_position();
        const [w, h] = actor.get_transformed_size();
        finger.notify_touch_down(GLib.get_monotonic_time(), 0, x + w / 2, y + h / 2);
        await sleep(60);
        finger.notify_touch_up(GLib.get_monotonic_time(), 0);
    };
    await show();
    const music = Gio.Subprocess.new(['pw-cat', '--playback', '--raw', '--rate', '48000', '--channels', '1', '--format', 's16',
        '--media-role', 'Music', '/dev/zero'], Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
    for (let i = 0; i < 50 && !await feeds('speaker'); i++)
        await sleep(100);
    check('B music plays on the loudspeaker', await feeds('speaker') > 0 && await feeds('headphones') === 0);
    await tap(button('Headphones'));
    await until(() => checked() === 'Headphones' && slider().stream?.name === 'headphones');
    for (let i = 0; i < 50 && !await feeds('headphones'); i++)
        await sleep(100);
    check('B a tap: it plays on the headphones', await feeds('headphones') > 0 && await feeds('speaker') === 0,
        `headphones ${await feeds('headphones')}, loudspeaker ${await feeds('speaker')}`);
    check('B the headphones are checked', checked() === 'Headphones', checked());
    check('B the slider has their volume', slider().stream?.name === 'headphones', slider().stream?.name);
    check('B the shade stays open', menu.isOpen);
    await tap(button('Speaker'));
    await until(() => checked() === 'Speaker' && slider().stream?.name === MEDIA);
    for (let i = 0; i < 50 && !await feeds('speaker'); i++)
        await sleep(100);
    check('B and back, with media\'s volume', await feeds('speaker') > 0 && await feeds('headphones') === 0 &&
        checked() === 'Speaker' && slider().stream?.name === MEDIA, `${checked()}, ${slider().stream?.name}`);
    music.force_exit();
    await tap(button('Headset'));
    await until(() => checked() === 'Headset');
    check('B another port of the same sink', checked() === 'Headset', checked());
    await tap(button('Speaker'));
    await until(() => checked() === 'Speaker');

    // the shade must not be wider than the screen with larger text
    const fits = () => {
        const [left] = outputs().row.get_transformed_position();
        const right = left + outputs().row.get_transformed_size()[0];
        return buttons().every(b => {
            const [x] = b.get_transformed_position();
            const [w, h] = b.get_transformed_size();
            return h >= 48 && w >= 48 && x >= left - 1 && x + w <= right + 1;
        }) && left >= 0 && right <= global.stage.width;
    };
    // no name is cut
    const whole = () => buttons().every(b => !b.child.get_last_child().clutter_text.get_layout().is_ellipsized());
    const sizes = () => buttons().map(b => b.get_transformed_size().map(Math.round).join('x')).join(' ');
    const place = name => button(name).get_transformed_position().map(Math.round);
    check('E 48 px, inside the screen', fits() && whole(), sizes());
    const [first, second] = buttons().map(b => b.accessible_name);
    check('E two beside each other', place(first)[1] === place(second)[1] && place(first)[0] < place(second)[0]);
    const direction = Clutter.TextDirection;
    outputs().row.set_text_direction(direction.RTL);
    await sleep(300);
    check('E from right to left the first is on the right', place(first)[0] > place(second)[0]);
    outputs().row.set_text_direction(direction.LTR);
    const look = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
    look.set_double('text-scaling-factor', 1.5);
    await sleep(800);
    check('E and with text at 150 %, where a name needs the whole width', fits() && whole(), sizes());
    look.reset('text-scaling-factor');
    await until(() => place(first)[1] === place(second)[1]);
    check('E and two beside each other again', place(first)[1] === place(second)[1], sizes());
    const icons = ['Speaker', 'Headphones', 'Headset'].map(n => button(n).child.get_first_child().icon_name).join(' ');
    check('E an icon each', icons === 'audio-speakers-symbolic audio-headphones-symbolic audio-headset-symbolic', icons);
    const states = name => button(name).get_accessible().ref_state_set();
    check('E a screen reader hears radio buttons, one checked',
        button('Speaker').get_accessible().get_role() === Atk.Role.RADIO_BUTTON &&
        states('Speaker').contains_state(Atk.StateType.CHECKED) && !states('Headphones').contains_state(Atk.StateType.CHECKED));

    await card('available 2 0');
    await until(() => names() === 'Headphones, Speaker');
    check('C nothing plugged in: no button', names() === 'Headphones, Speaker', names());
    await card('available 1 0');
    await until(() => !outputs().row.visible);
    check('C one output: no row and no arrow', !outputs().row.visible && !slider().menuEnabled, names());
    await card('available 1 1');
    await until(() => names() === 'Headphones, Speaker');
    check('C plugged in: they are back', names() === 'Headphones, Speaker', names());

    // ModemManager's call, on the test's own system bus
    const MM = 'org.freedesktop.ModemManager1', path = `/${MM.replaceAll('.', '/')}`;
    let owned = false;
    const owner = Gio.bus_own_name_on_connection(Gio.DBus.system, MM, Gio.BusNameOwnerFlags.NONE, () => (owned = true), null);
    await until(() => owned);
    await sleep(300);
    const signal = (name, type, value) => Gio.DBus.system.emit_signal(null, path, 'org.freedesktop.DBus.ObjectManager', name,
        new GLib.Variant(type, value));
    signal('InterfacesAdded', '(oa{sa{sv}})', [`${path}/Call/0`, {[`${MM}.Call`]: {State: new GLib.Variant('i', 4)}}]);
    await until(() => !outputs().row.visible);
    check('D in a call: no row', !outputs().row.visible && !slider().menuEnabled);
    signal('InterfacesRemoved', '(oas)', [`${path}/Call/0`, [`${MM}.Call`]]);
    await until(() => outputs().row.visible);
    check('D afterwards it is back', names() === 'Headphones, Speaker', names());
    Gio.bus_unown_name(owner);

    const {outputNames} = await import(`file://${extension().path}/outputs.js`);
    const phone = {description: 'Speaker', origin: 'Built-in Audio', sink: 'alsa_output.platform-sound.HiFi__Speaker__sink'};
    const head = {description: 'Headphones', origin: 'My Headset', sink: 'bluez_output.x.1'};
    const usb = description => ({description, origin: 'USB Audio', sink: 'alsa_output.usb-x'});
    const called = (...devices) => outputNames(devices, s => s.toUpperCase()).join(', ');
    check('F the phone\'s by its port, a headset by its name', called(phone, head) === 'SPEAKER, My Headset', called(phone, head));
    check('F two of one device', called(phone, usb('Headphones'), usb('Line Out')) ===
        'SPEAKER, HEADPHONES – USB Audio, Line Out – USB Audio', called(phone, usb('Headphones'), usb('Line Out')));

    const Outputs = outputs().constructor;
    menu.close(false);
    await Main.extensionManager.disableExtension('shell@atoll');
    await until(() => slider().menuEnabled);
    check('G off: GNOME\'s own arrow', slider().menuEnabled && !Object.hasOwn(slider(), '_sync'));

    const {quickSettings} = Main.panel.statusArea;
    const grid = menu._grid;
    const own = slider();
    const before = own.get_previous_sibling();
    const takeOut = () => grid.remove_child(own);
    const putIn = () => {
        grid.insert_child_above(own, before);
        grid.layout_manager.child_set_property(grid, own, 'column-span', 2);
    };
    const make = () => new Outputs({mixer, quickSettings, calls: {active: false, onChanged: () => () => {}}, gettext: s => s});
    const waits = () => GObject.signal_handler_find(own, {signalId: 'parent-set'}) !== 0;
    const children = grid.get_n_children();
    const indicators = quickSettings._indicators.get_n_children();
    takeOut();
    let early = make();
    await sleep(300);
    check('H no slider in the grid: it waits, and nothing runs', waits() && !early._idle && !early.row.get_parent());
    putIn();
    await until(() => early.row.get_parent());
    check('H the row comes right under the slider', early.row.get_previous_sibling() === own && early.row.visible && !waits());
    early.destroy();
    const clean = () => grid.get_n_children() === children && quickSettings._indicators.get_n_children() === indicators &&
        !waits() && !Object.hasOwn(own, '_sync') && own.menuEnabled;
    check('H ended: nothing is left', clean());
    takeOut();
    early = make();
    early.destroy();
    putIn();
    await sleep(300);
    check('H ended before the slider came: nothing is left', clean());
    takeOut();
    early = make();
    putIn();
    early.destroy();
    await sleep(300);
    check('H ended right after it came: nothing is left', clean());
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
