// The volume slider and the volume keys where media, the ringtone and the alarm have a volume each. There WirePlumber
// has a sink for each role (input.loopback.sink.role.*) and says in its metadata whose volume is to be changed now
// (current.role-based.volume.control): the ringtone's while it rings, media's, or none, which means the output's, as in
// a call. The slider in the quick settings and the keys follow that. The roles' sinks are no outputs to choose from, so
// they are not in the slider's list.
//
// An alarm is never muted and has a least volume, which the policy keeps (role-volumes.lua); the keys stop there. The
// mobile network's highest warnings have a sink whose volume nobody changes: while one is heard, the keys and the slider
// have the volume they had before.
//
// Where there is no such sink (a computer, a phone without atoll-phone) nothing of the shell is changed: no slider, no key
// and no list, and no process runs. What counts is that the sinks are there, not the device.
//
// gnome-settings-daemon handles the volume keys and knows the output alone. So a key is taken here, before it hears of it
// (accelerators.js), only while a role's volume is to be changed; the steps are gnome-settings-daemon's own.
//
// The metadata is read by a pw-metadata of its own. WirePlumber's library crashed in GJS when PipeWire ended (0.5.21), and
// a crash here ends the session. The process has a property (pipewire/client.conf.d) by which the policy sees that a
// shell sets the media volume; it ends with the shell, also when that is killed, and the policy goes back to the
// output's volume.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gvc from 'gi://Gvc';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {addAcceleratorFilter} from './accelerators.js';

export const ROLE_SINK = /^input\.loopback\.sink\.role\./;
export const KEY = 'current.role-based.volume.control';
const RINGING = /\.(ringtone|alarm|emergency)$/;
const ALARM = /\.alarm$/;
const WARNING = /\.emergency$/;
// role-volumes.lua's ALARM_LEAST, on PulseAudio's scale
const ALARM_LEAST = 0.3;
const RETRY_S = 3;

// gnome-settings-daemon's plugins/media-keys: the step of a precise key, in percent, and the keys' XKB keycodes (evdev + 8)
const PRECISE_STEP = 2;
const KEYCODES = [[121, 'mute'], [122, 'down'], [123, 'up']];
const {SHIFT_MASK, CONTROL_MASK, MOD1_MASK} = Clutter.ModifierType;
const MODIFIERS = [0, CONTROL_MASK, SHIFT_MASK, SHIFT_MASK | CONTROL_MASK, MOD1_MASK, MOD1_MASK | CONTROL_MASK];

// The name of the sink a line of `pw-metadata -m` gives (null: none), or undefined when the line is about something else
export function controlledSink(line) {
    if (/^remove: id:0 (all keys|key:'current\.role-based\.volume\.control')/.test(line))
        return null;
    const value = line.match(/^update: id:0 key:'current\.role-based\.volume\.control' value:'(.*)' type:/)?.[1];
    if (value === undefined)
        return undefined;
    try {
        return JSON.parse(value).name ?? null;
    } catch {
        return null;
    }
}

// What gnome-settings-daemon makes of a volume key (do_sound_action()): {volume, muted}. @least: more than 0 for a volume
// that is never muted
export function step(key, {volume, muted}, {size, max, least = 0}) {
    if (least > 0 && key !== 'up')
        return {volume: Math.max(least, key === 'down' ? volume - size : volume), muted: false};
    if (key === 'mute')
        return {volume, muted: !muted};
    if (key === 'down')
        return volume <= size ? {volume: 0, muted: true} : {volume: volume - size, muted};
    // out of mute, the volume goes up only from 0
    return {volume: !muted || volume === 0 ? Math.max(volume, Math.min(volume + size, max)) : volume, muted: false};
}

// `pw-metadata -m`, started again while it is wanted
class Metadata {
    constructor(configDir, onChanged) {
        this._configDir = configDir;
        this._onChanged = onChanged;
        this._cancellable = null;
        this._retry = 0;
        this.name = null;
        this.changeable = null;     // the last one that was not a warning's
    }

    start() {
        if (this._cancellable)
            return;
        const cancellable = this._cancellable = new Gio.Cancellable();
        this._run(cancellable).catch(e => {
            if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                console.error(`Atoll: role volumes: ${e.message}`);
        }).finally(() => {
            if (cancellable.is_cancelled())
                return;
            this._end();
            this._set(null);
            this._retry = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, RETRY_S, () => {
                this._retry = 0;
                this._cancellable = null;
                this.start();
                return GLib.SOURCE_REMOVE;
            });
        });
    }

    stop() {
        this._cancellable?.cancel();
        this._cancellable = null;
        if (this._retry)
            GLib.source_remove(this._retry);
        this._retry = 0;
        this._end();
        this._set(null);
    }

    _end() {
        this._process?.force_exit();
        this._process = null;
    }

    async _run(cancellable) {
        const launcher = Gio.SubprocessLauncher.new(Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
        launcher.setenv('XDG_CONFIG_HOME', this._configDir, true);
        // the kernel ends it with the shell, however that ends
        const process = this._process =
            launcher.spawnv(['setpriv', '--pdeathsig', 'KILL', 'pw-metadata', '-m', '0', KEY]);
        const lines = Gio.DataInputStream.new(process.get_stdout_pipe());
        for (;;) {
            // eslint-disable-next-line no-await-in-loop
            const line = await new Promise((resolve, reject) => {
                lines.read_line_async(GLib.PRIORITY_DEFAULT, cancellable, (_lines, res) => {
                    try {
                        resolve(lines.read_line_finish_utf8(res)[0]);
                    } catch (e) {
                        reject(e);
                    }
                });
            });
            if (line === null)
                return;
            const name = controlledSink(line);
            if (name !== undefined)
                this._set(name);
        }
    }

    _set(name) {
        if (name === this.name)
            return;
        this.name = name;
        if (!WARNING.test(name ?? ''))
            this.changeable = name;
        this._onChanged();
    }
}

export class RoleVolumes {
    // @mixer: the shell's Gvc.MixerControl; @indicator: () => the quick settings' OutputIndicator, once it is there;
    // @service: the shell's D-Bus service, which hands the keys on; @configDir: pipewire/client.conf.d's parent
    constructor({mixer, indicator, service, configDir}) {
        this._mixer = mixer;
        this._getIndicator = indicator;
        this._service = service;
        this._indicator = null;
        this._handlers = new Set();
        this._metadata = new Metadata(configDir, () => {
            this._readOutput();
            for (const h of [...this._handlers])
                h();
        });
        this._mixerIds = ['stream-added', 'stream-removed', 'state-changed'].map(signal =>
            mixer.connect(signal, () => this._sync()));
        this._sync();
    }

    _roleSinks() {
        return this._mixer.get_state() === Gvc.MixerControlState.READY
            ? this._mixer.get_sinks().filter(s => ROLE_SINK.test(s.name)) : [];
    }

    // the role's sink whose volume is to be changed now, or null: the output's
    get stream() {
        const name = this._metadata.changeable;
        return name ? this._roleSinks().find(s => s.name === name) ?? null : null;
    }

    // the ringtone, an alarm or a warning sounds
    get ringing() {
        return RINGING.test(this._metadata.name ?? '');
    }

    // callback() whenever another role's volume is to be changed, so also when `ringing` changes
    onChanged(callback) {
        this._handlers.add(callback);
        return () => this._handlers.delete(callback);
    }

    _sync() {
        const there = this._roleSinks().length > 0;
        if (there && !this._indicator)
            this._take();
        else if (!there && this._indicator)
            this._giveBack();
        else if (there)
            this._readOutput();
    }

    _take() {
        const indicator = this._getIndicator();
        const slider = indicator?._output;
        if (!slider?._deviceItems || !indicator._readOutput || !slider._addDevice || !slider._findHeadphones) {
            console.error('Atoll: role volumes: not the volume slider this was made for; left as it is');
            return;
        }
        this._indicator = indicator;
        const self = this;
        indicator._readOutput = function () {
            const stream = self.stream ?? this._control.get_default_sink();
            if (stream !== this._output.stream)
                this._output.stream = stream;
        };
        slider._addDevice = function (id) {
            if (!self._isRoleDevice(id))
                Object.getPrototypeOf(this)._addDevice.call(this, id);
        };
        // a role's sink has no port: what it plays on has
        slider._findHeadphones = function (sink) {
            const output = ROLE_SINK.test(sink.name) ? self._mixer.get_default_sink() : sink;
            return output ? Object.getPrototypeOf(this)._findHeadphones.call(this, output) : false;
        };
        for (const id of [...slider._deviceItems.keys()]) {
            if (this._isRoleDevice(id))
                slider._removeDevice(id);
        }
        this._unfilter = addAcceleratorFilter(this._service, (action, _device, _timestamp, pass) => {
            if (!this._key(action))
                pass();
        });
        this._mediaKeys = this._mediaKeySettings();
        this._metadata.start();
        this._readOutput();
    }

    _giveBack() {
        const slider = this._indicator._output;
        this._unfilter?.();
        this._unfilter = null;
        delete this._indicator._readOutput;
        delete slider._addDevice;
        delete slider._findHeadphones;
        const indicator = this._indicator;
        this._indicator = null;
        this._metadata.stop();
        this._mediaKeys = null;
        if (this._mixer.get_state() !== Gvc.MixerControlState.READY)
            return;
        for (const sink of this._roleSinks()) {
            const device = this._mixer.lookup_device_from_stream(sink);
            if (device)
                slider._addDevice(device.get_id());
        }
        indicator._readOutput();
    }

    _isRoleDevice(id) {
        const device = this._mixer.lookup_output_id(id);
        const stream = device ? this._mixer.lookup_stream_id(device.stream_id) : null;
        return !!stream && ROLE_SINK.test(stream.name);
    }

    _readOutput() {
        if (this._indicator && this._mixer.get_state() === Gvc.MixerControlState.READY)
            this._indicator._readOutput();
    }

    _mediaKeySettings() {
        const schema = Gio.SettingsSchemaSource.get_default()
            .lookup('org.gnome.settings-daemon.plugins.media-keys', true);
        return schema?.has_key('volume-step') ? new Gio.Settings({settings_schema: schema}) : null;
    }

    // takes the press of a volume key while a role's volume is to be changed
    _key(action) {
        const {stream} = this;
        if (!stream || action === Meta.KeyBindingAction.NONE)
            return false;
        for (const [keycode, key] of KEYCODES) {
            for (const modifiers of MODIFIERS) {
                // looked up at each press: gnome-settings-daemon grabs its keys again when it restarts
                if (global.display.get_keybinding_action(keycode, modifiers) === action) {
                    this._change(stream, key, modifiers);
                    return true;
                }
            }
        }
        return false;
    }

    _change(stream, key, modifiers) {
        const slider = this._indicator._output;
        const full = this._mixer.get_vol_max_norm();
        const percent = modifiers & SHIFT_MASK ? PRECISE_STEP : this._mediaKeys?.get_int('volume-step') ?? 6;
        const now = {volume: stream.volume, muted: stream.is_muted};
        const next = step(key, now, {size: Math.floor(full * percent / 100), max: slider.getMaxLevel() * full,
            least: ALARM.test(stream.name) ? Math.ceil(ALARM_LEAST * full) : 0});
        if (next.muted !== now.muted)
            stream.change_is_muted(next.muted);
        if (next.volume !== now.volume && stream.set_volume(next.volume))
            stream.push_volume();
        // what the slider shows is the level PulseAudio told of last, which is not the new one yet
        const level = next.volume / full;
        const icon = next.muted || next.volume <= 0
            ? 0 : Math.min(Math.max(Math.ceil(3 * level), 1), slider._icons.length - 1);
        Main.osdWindowManager.showAll(new Gio.ThemedIcon({name: slider._icons[icon]}), null, next.muted ? 0 : level, slider.getMaxLevel());
        if (!(modifiers & MOD1_MASK) && (next.muted !== now.muted || next.volume !== now.volume))
            slider._notifyVolumeChange();
    }

    destroy() {
        this._mixerIds.forEach(id => this._mixer.disconnect(id));
        this._mixerIds = [];
        if (this._indicator)
            this._giveBack();
        this._metadata.stop();
    }
}
