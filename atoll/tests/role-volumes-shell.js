// role-volumes-shell.sh's automation script, inside a headless GNOME Shell in the atoll mode, with a sound card and with
// atoll-phone's sound policy or without it.
//   A  the slider shows media's volume and sets it; the list of outputs has the outputs and no role's sink
//   B  the keys change media's volume by gnome-settings-daemon's steps, and gnome-settings-daemon does not hear of them
//   C  while it rings, the slider and the keys have the ringtone's volume, and media's afterwards
//   C  an alarm: the keys stop at 30 %, and it is never muted; while a warning is heard the keys have media's volume
//   D  in a call and on headphones they have the output's: the keys go on to gnome-settings-daemon
//   E  media muted by the key: the ringtone is not
//   F  pw-metadata killed, WirePlumber started again: the output's volume meanwhile, then media's again
//   G  the extension off: the shell's own slider, list and keys, no process left, the loudspeaker's own volume back
//      and none after the shell ends
//   H  without the policy: nothing of the shell is changed, no process runs
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gvc from 'gi://Gvc';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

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
const role = name => `input.loopback.sink.role.${name}`;
const MEDIA = role('multimedia'), RING = role('ringtone'), ALARM = role('alarm'), WARNING = role('emergency');
const start = (...argv) => Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
const command = (...argv) => new Promise(resolve => {
    const p = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
    p.communicate_utf8_async(null, null, (_p, res) => resolve(p.communicate_utf8_finish(res)[1].trim()));
});
const play = name => start('pw-cat', '--playback', '--raw', '--rate', '48000', '--channels', '1', '--format', 's16',
    '--media-role', name, '/dev/zero');
// this shell's pw-metadata processes
function monitors() {
    const me = new Gio.Credentials().get_unix_pid();
    const found = [];
    const dir = Gio.File.new_for_path('/proc').enumerate_children('standard::name', 0, null);
    for (let info; (info = dir.next_file(null));) {
        try {
            const [, bytes] = GLib.file_get_contents(`/proc/${info.get_name()}/stat`);
            const [, pid, comm, ppid] = new TextDecoder().decode(bytes).match(/^(\d+) \((.*)\) \S (\d+)/);
            if (comm === 'pw-metadata' && Number(ppid) === me)
                found.push(pid);
        } catch {
            // no process
        }
    }
    return found;
}

// who opens the mixer first: a part of the extension that does it before the slider is there can cost it the outputs
let opened = '';
const {open} = Gvc.MixerControl.prototype;
Gvc.MixerControl.prototype.open = function () {
    opened ||= new Error().stack;
    return open.call(this);
};
let mixer = null;               // not asked for before the slider is there, for the same reason
const indicator = () => Main.panel.statusArea.quickSettings?._volumeOutput;
const slider = () => indicator()._output;
const shown = () => slider().stream?.name;
const sink = name => mixer.get_sinks().find(s => s.name === name);
const percent = name => {
    const s = sink(name);
    return s ? `${Math.round(100 * s.volume / mixer.get_vol_max_norm())}${s.is_muted ? ' muted' : ''}` : 'none';
};
// the loudspeaker's sink has two ports, the loudspeaker and a headset
const listed = () => [...slider()._deviceItems.keys()]
    .map(id => mixer.lookup_stream_id(mixer.lookup_output_id(id)?.stream_id)?.name).filter(Boolean).sort().join(' ');
const own = () => ['_addDevice', '_findHeadphones'].some(p => Object.hasOwn(slider(), p)) ||
    Object.hasOwn(indicator(), '_readOutput');

async function test() {
    // Debian's shell has the extension off while it is locked, Atoll's has it on
    Main.screenShield.deactivate(false);
    await until(() => indicator());
    mixer = getMixerControl();
    check('A the shell opened the mixer, not the extension', opened.includes('OutputIndicator') &&
        !opened.includes('shell@atoll'), opened.includes('OutputIndicator') ? '' : opened.replaceAll('\n', ' < ').slice(0, 300));
    await until(() => !Main.screenShield.locked && Main.sessionMode.currentMode === 'atoll', 30000);
    // the keys as gnome-settings-daemon grabs them, and what it would hear
    const service = Main.shellDBusService;
    const heard = [];
    service._emitAcceleratorSignal = (_signal, action) => heard.push(action);
    const gsd = Gio.DBusConnection.new_for_address_sync(GLib.getenv('DBUS_SESSION_BUS_ADDRESS'),
        Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, null, null);
    for (const key of ['Raise', 'Lower'])
        service._grabAcceleratorForSender(`XF86Audio${key}Volume`, Shell.ActionMode.ALL, 0, gsd.get_unique_name());
    service._grabAcceleratorForSender('XF86AudioMute', Shell.ActionMode.ALL, 0, gsd.get_unique_name());
    const keyboard = global.stage.context.get_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    // UP, DOWN, MUTE: evdev codes. Resolves with how many presses went on to gnome-settings-daemon
    const UP = 115, DOWN = 114, MUTE = 113;
    const press = async code => {
        const before = heard.length;
        keyboard.notify_key(GLib.get_monotonic_time(), code, Clutter.KeyState.PRESSED);
        await sleep(30);
        keyboard.notify_key(GLib.get_monotonic_time(), code, Clutter.KeyState.RELEASED);
        await sleep(400);       // the screenshot chord keeps volume down for 150 ms
        return heard.length - before;
    };
    let osd = 0, osdLevel = 0;
    const {showAll} = Main.osdWindowManager;
    Main.osdWindowManager.showAll = (...args) => {
        osd++;
        osdLevel = args[2];
        return showAll.apply(Main.osdWindowManager, args);
    };

    const [, text] = GLib.file_get_contents(`${GLib.getenv('XDG_RUNTIME_DIR')}/case`);
    await until(() => sink('speaker') && sink('headphones'));
    await command('pactl', 'set-default-sink', 'speaker');
    if (new TextDecoder().decode(text).trim() === 'without') {
        await sleep(3000);
        check('H the slider has the output', shown() === 'speaker' && percent('speaker') === '50',
            `${shown()} ${percent('speaker')}`);
        check('H its list has the outputs', listed() === 'headphones speaker speaker', listed());
        check('H the keys are gnome-settings-daemon\'s', await press(UP) + await press(DOWN) + await press(MUTE) === 3 &&
            percent('speaker') === '50' && osd === 0, `${heard.length} heard, ${percent('speaker')}, osd ${osd}`);
        check('H nothing of the shell is changed', !own() && monitors().length === 0, `processes ${monitors().length}`);
        return;
    }

    await until(() => shown() === MEDIA && percent(MEDIA) === '50' && percent('speaker') === '100');
    check('A the slider has media\'s volume, which was the loudspeaker\'s', shown() === MEDIA && percent(MEDIA) === '50' &&
        Math.abs(slider().slider.value - 0.5) < 0.01, `${shown()} ${percent(MEDIA)} ${slider().slider.value}`);
    if (failures)
        return;
    check('A the loudspeaker is at 100 %', percent('speaker') === '100', percent('speaker'));
    check('A the list has the outputs alone', listed() === 'headphones speaker speaker', listed());
    slider().slider.value = 0.3;
    await until(() => percent(MEDIA) === '30');
    check('A the slider sets media\'s volume', percent(MEDIA) === '30' && percent('speaker') === '100',
        `${percent(MEDIA)}, loudspeaker ${percent('speaker')}`);

    check('B up is not gnome-settings-daemon\'s', await press(UP) === 0, `${heard.length} heard`);
    check('B up, by 6 %', percent(MEDIA) === '36' && osd > 0, `${percent(MEDIA)}, osd ${osd}`);
    await press(DOWN);
    await press(DOWN);
    check('B down, twice', percent(MEDIA) === '24' && percent('speaker') === '100', percent(MEDIA));

    const ring = play('Ringtone');
    await until(() => shown() === RING);
    check('C ringing: the slider has the ringtone\'s volume', shown() === RING, shown());
    await press(DOWN);
    check('C and the keys', percent(RING) === '94' && percent(MEDIA) === '24', `${percent(RING)}, media ${percent(MEDIA)}`);
    ring.force_exit();
    await until(() => shown() === MEDIA);
    check('C then media\'s again', shown() === MEDIA, shown());

    const alarm = play('Alarm');
    await until(() => shown() === ALARM);
    await command('pactl', 'set-sink-volume', ALARM, '40%');
    await until(() => percent(ALARM) === '40');
    for (const [key, name, want] of [[DOWN, 'down', '34'], [DOWN, 'down', '30'], [DOWN, 'down', '30'], [MUTE, 'mute', '30']]) {
        await press(key);
        check(`C an alarm, ${name}: ${want} %, and shown so`, percent(ALARM) === want &&
            Math.round(100 * osdLevel) === Number(want), `${percent(ALARM)}, shown ${osdLevel}`);
    }
    slider().slider.value = 0;
    await sleep(700);
    check('C the slider at 0: it goes back to 30 %', percent(ALARM) === '30' && Math.abs(slider().slider.value - 0.3) < 0.01,
        `${percent(ALARM)} ${slider().slider.value}`);
    await press(UP);
    check('C up', percent(ALARM) === '36', percent(ALARM));
    alarm.force_exit();
    await until(() => shown() === MEDIA);

    const warning = play('Emergency');
    const roles = Main.extensionManager.lookup('shell@atoll').stateObj;
    const part = roles._parts[roles._running.indexOf('rolevolumes')];
    await until(() => part.ringing);
    check('C a warning: the slider keeps media\'s volume', part.ringing && shown() === MEDIA, shown());
    await press(DOWN);
    await press(MUTE);
    check('C and the keys', percent(MEDIA) === '18 muted' && percent(WARNING) === '100' && percent('speaker') === '100',
        `${percent(MEDIA)}, ${percent(WARNING)}, ${percent('speaker')}`);
    warning.force_exit();
    await until(() => !part.ringing);
    await press(MUTE);
    await press(UP);

    const call = play('Communication');
    await until(() => shown() === 'speaker' && percent('speaker') === '50');
    check('D in a call the slider has the call\'s volume', shown() === 'speaker' && percent('speaker') === '50',
        `${shown()} ${percent('speaker')}`);
    check('D and the keys', await press(UP) === 1 && percent(MEDIA) === '24', `${heard.length} heard`);
    call.force_exit();
    await until(() => shown() === MEDIA);
    await command('pactl', 'set-default-sink', 'headphones');
    await until(() => shown() === 'headphones');
    check('D the headphones have their own volume', shown() === 'headphones' && await press(UP) === 1, shown());
    await command('pactl', 'set-default-sink', 'speaker');
    await until(() => shown() === MEDIA);
    check('D back on the loudspeaker: media\'s', shown() === MEDIA && percent(MEDIA) === '24', `${shown()} ${percent(MEDIA)}`);

    await press(MUTE);
    check('E muted: media, not the ringtone or the loudspeaker', sink(MEDIA).is_muted && !sink(RING).is_muted &&
        !sink('speaker').is_muted, `${percent(MEDIA)}, ${percent(RING)}, ${percent('speaker')}`);
    await press(UP);
    check('E up: heard again, as loud as before', percent(MEDIA) === '24', percent(MEDIA));

    check('F one process', monitors().length === 1, `${monitors().length}`);
    await command('kill', ...monitors());
    await until(() => shown() === 'speaker');
    check('F killed: the output\'s volume', shown() === 'speaker', shown());
    await until(() => shown() === MEDIA);
    check('F it runs again: media\'s', shown() === MEDIA && monitors().length === 1, `${shown()} ${monitors().length}`);
    await command('sh', '-c', 'kill $(cat $XDG_RUNTIME_DIR/wp.pid)');
    await until(() => !sink(MEDIA) && !own() && monitors().length === 0);
    check('F WirePlumber ended: the shell\'s own slider', !own() && monitors().length === 0, `processes ${monitors().length}`);
    start(`${bin}/wp`);
    await until(() => shown() === MEDIA && percent('speaker') === '100', 12000);
    check('F it runs again: media\'s volume as it was', shown() === MEDIA && percent(MEDIA) === '24',
        `${shown()} ${percent(MEDIA)}`);

    await Main.extensionManager.disableExtension('shell@atoll');
    await until(() => shown() === 'speaker' && percent('speaker') === '50');
    check('G off: the loudspeaker with its own volume', shown() === 'speaker' && percent('speaker') === '50',
        `${shown()} ${percent('speaker')}`);
    check('G the shell\'s own slider and list', !own() && listed().includes(MEDIA) && listed().includes('speaker'), listed());
    check('G the keys are gnome-settings-daemon\'s', await press(UP) === 1, `${heard.length} heard`);
    check('G no process left', monitors().length === 0, `${monitors().length}`);

    // the shell ends now with the extension on; role-volumes-shell.sh looks for the process then
    await Main.extensionManager.enableExtension('shell@atoll');
    await until(() => shown() === MEDIA);
    GLib.file_set_contents(`${GLib.getenv('XDG_RUNTIME_DIR')}/monitor.pid`, monitors().join(' '));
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
