// Where sound plays: GNOME's own list, behind the arrow at the end of the volume slider in the quick settings, made to fit a
// phone. The arrow is there only while there is a choice; the icon before the slider shows headphones while they play.
//
// As GNOME has it, the list does not do on a phone:
// - it offers the earpiece, always: that port belongs to the card's voice call profiles, has no jack to say it is not
//   there, and choosing it takes the card out of the profile media plays in (read on a OnePlus 6T, 2026-12-23);
// - it has a Bluetooth headset twice: for music and, as "Handsfree", for calls (handsfreePairs());
// - its names are long ("Speaker – Built-in Audio"), and the arrow is a small target for a finger.
// What is chosen is GNOME's to do (change_output(): the default sink, which streams that play follow).
//
// In a call there is no arrow: earpiece, loudspeaker or headset is Calls' choice then.
import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Gvc from 'gi://Gvc';

import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {ROLE_SINK} from './rolevolumes.js';

const TARGET = 48;       // px, for a finger
const GAP = 2;           // px more between slider and arrow: 48 = 28 (the arrow) + 2 × 6 (spacing) + 2 + 6 (the slider's padding)
const EARPIECE = /\b(earpiece|handset)\b/i;
// sinks of a device of its own: its name says more than its port's
const EXTERNAL = /^(bluez_output\.|alsa_output\.usb-)/;
// The outputs of a Bluetooth device, as PipeWire names them (spa/plugins/bluez5/bluez5-device.c, build_route()): what kind
// of device it is, then "-output" for music, "-set-output" for a pair of LE Audio earbuds and "-hf-output" for calls. A
// device without a music profile has the last one alone.
const BLUETOOTH = /^(headset|handsfree|microphone|speaker|headphone|portable|car|hifi|phone|bluetooth)-(set-|hf-)?output$/;
// what is plugged into the machine and has no sound card of its own: a port of the built-in one
const PLUGGED = /head-?(phone|set)|line-?\s?out|hdmi|displayport/i;
const isOwnDevice = ({port, sink}) => EXTERNAL.test(sink ?? '') || BLUETOOTH.test(port ?? '');
// the names ALSA's use case files and PulseAudio give the ports of a phone, in English
const PORT_NAMES = ['Speaker', 'Headphones', 'Headset'];
const _ = s => s;       // marks a string for the catalogue
export const NAMES = {Speaker: _('Speaker'), Headphones: _('Headphones'), Headset: _('Headset')};

// What to call each of @devices, [{port, description, origin, sink}] (sink: its sink's name, or null). The phone's own outputs
// by their port ("Speaker"), a headset by its name, and both where that is not enough to tell two apart; two of the same
// name and kind are numbered.
export function outputNames(devices, translate = s => s) {
    const port = d => PORT_NAMES.includes(d.description) ? translate(NAMES[d.description]) : d.description;
    // a Bluetooth device in its other profile has no sink to know it by
    const short = devices.map(d => (isOwnDevice(d) && d.origin) || port(d) || d.origin || '');
    const count = (list, name) => list.filter(n => n === name).length;
    const long = devices.map(d => d.origin && d.description ? `${port(d)} – ${d.origin}` : '');
    return short.map((name, i) => {
        if (count(short, name) < 2)
            return name;
        return long[i] && count(long, long[i]) < 2 ? long[i] : `${name} (${count(short.slice(0, i + 1), name)})`;
    });
}

// Whether an output is one to choose for media: PORT its port's name, SINK its sink's
export function isOffered({port, description, sink}) {
    return !ROLE_SINK.test(sink ?? '') && !EARPIECE.test(port ?? '') && !EARPIECE.test(description ?? '');
}

// Whether an output is heard by the one who wears or plugged it ('outside': Bluetooth, USB, a jack) or by everybody
// around ('inside': the loudspeaker). 'unknown' where that says nothing about media: no output, PipeWire's dummy while
// the card changes its profile, a role's sink, the earpiece in a call
export function outputPlace({port, description, sink}) {
    if (isOwnDevice({port, sink}))
        return 'outside';
    if (!sink || sink === 'auto_null' || !isOffered({port, description, sink}))
        return 'unknown';
    return PLUGGED.test(`${port ?? ''} ${description ?? ''}`) ? 'outside' : 'inside';
}

// Where sound plays now, for callpause.js. `now` is outputPlace() of the default output, or null while there is no mixer or it
// is not ready
export class OutputPlace {
    constructor() {
        this._mixer = null;
        this._ids = [];
        this._handlers = new Set();
    }

    watch(mixer) {
        this._mixer = mixer;
        this._ids = ['active-output-update', 'default-sink-changed', 'stream-added', 'stream-removed', 'state-changed']
            .map(signal => mixer.connect(signal, () => this._changed()));
        this._changed();
    }

    get now() {
        if (this._mixer?.get_state() !== Gvc.MixerControlState.READY)
            return null;
        const sink = this._mixer.get_default_sink();
        const device = sink && this._mixer.lookup_device_from_stream(sink);
        return outputPlace({port: device?.port_name, description: device?.description, sink: sink?.name});
    }

    _changed() {
        for (const h of [...this._handlers])
            h();
    }

    onChanged(callback) {
        this._handlers.add(callback);
        return () => this._handlers.delete(callback);
    }

    destroy() {
        this._handlers.clear();
        this._ids.splice(0).forEach(id => this._mixer.disconnect(id));
        this._mixer = null;
    }
}

// The hands-free output of a Bluetooth device that has one for music too, to that one: Map id → id. @devices: [{id, port,
// origin}].
//
// Gvc has the card of an output, but not for JavaScript (reading `card` throws, card.get_ports() crashes). What two
// outputs of one card have in common is the kind of device in the port's name, the device's name, and the order: a
// card's outputs are made one after the other, music first. So of two headsets with the same name each gets its own.
export function handsfreePairs(devices) {
    const kind = ({port, origin}) => {
        const [, form, profile] = port?.match(BLUETOOTH) ?? [];
        return form ? {device: `${form} ${origin}`, handsfree: profile === 'hf-'} : null;
    };
    const known = devices.map(d => ({id: d.id, ...kind(d)})).filter(d => d.device).sort((a, b) => a.id - b.id);
    const music = known.filter(d => !d.handsfree);
    const pairs = new Map();
    const pair = (handsfree, other) => {
        if (!other)
            return;
        pairs.set(handsfree.id, other.id);
        music.splice(music.indexOf(other), 1);
    };
    const calls = known.filter(d => d.handsfree);
    for (const one of calls)
        pair(one, music.findLast(d => d.device === one.device && d.id < one.id));
    // music's profile can connect after the other
    for (const one of calls.filter(d => !pairs.has(d.id)))
        pair(one, music.find(d => d.device === one.device));
    return pairs;
}

// The icon of an output: @kinds what is known of it (its port's name, its description, its device's form factor). GNOME's
// list has none for a sound card's ports and a coloured one for other devices.
export function outputIcon(...kinds) {
    const known = kinds.join(' ');
    if (/headset|hands-?free/i.test(known))
        return 'audio-headset-symbolic';
    if (/head-?phone/i.test(known))
        return 'audio-headphones-symbolic';
    return /hdmi|displayport/i.test(known) ? 'video-display-symbolic' : 'audio-speakers-symbolic';
}

// Makes the arrow, 28 px, one of 48 px to a finger: a child of its icon, larger than that, which only takes touches and hands
// them on. The rows above and below are 12 px away. The shade is clipped where the arrow ends (ShadeLayout), so it reaches
// over the gap before the arrow instead, which is that wide
const FingerTarget = GObject.registerClass(class FingerTarget extends Clutter.Constraint {
    vfunc_update_allocation(actor, box) {
        const icon = actor.get_parent();
        const {width, height} = icon;
        const end = (icon.get_parent().width - width) / 2;
        const x = actor.text_direction === Clutter.TextDirection.RTL ? -end : width + end - TARGET;
        box.init_rect(x, (height - TARGET) / 2, TARGET, TARGET);
    }
});

export class Outputs {
    // @mixer: the shell's Gvc.MixerControl; @quickSettings: the panel's, with its volume slider; @calls: ModemCalls;
    // @gettext: the extension's
    constructor({mixer, quickSettings, calls, gettext}) {
        this._mixer = mixer;
        this._calls = calls;
        this._gettext = gettext;
        this._mixerIds = [];
        const slider = quickSettings._volumeOutput?._output;
        if (!slider?._deviceItems || !slider._sync || !slider._setActiveDevice || !slider._menuButton || !slider.menu?._headerTitle) {
            console.error('Atoll: outputs: not the volume slider this was made for; left as it is');
            return;
        }
        this._slider = slider;
        this._title = slider.menu._headerTitle.text;
        slider.menu._headerTitle.text = gettext('Sound Output');
        this._target = new Clutter.Actor({reactive: true});
        this._target.add_constraint(new FingerTarget());
        slider._menuButton.child.add_child(this._target);
        this._gap = new Clutter.Actor({width: GAP});
        slider._menuButton.bind_property('visible', this._gap, 'visible', GObject.BindingFlags.SYNC_CREATE);
        slider._menuButton.get_parent().insert_child_below(this._gap, slider._menuButton);
        // the slider's own calls, when the list changes and when another output is in use
        const self = this;
        slider._sync = function () {
            Object.getPrototypeOf(this)._sync.call(this);
            self._sync();
        };
        slider._setActiveDevice = () => this._sync();

        // after the slider's own handlers, which keep the list
        this._mixerIds = ['active-output-update', 'default-sink-changed', 'stream-added', 'stream-removed', 'state-changed']
            .map(signal => mixer.connect(signal, () => this._sync()));
        this._uncall = calls.onChanged(() => this._sync());
        this._sync();
    }

    _devices() {
        return [...this._slider._deviceItems].map(([id, item]) => {
            const device = this._mixer.lookup_output_id(id);
            const sink = device && this._mixer.lookup_stream_id(device.stream_id);
            return {
                id,
                item,
                device,
                port: device?.port_name,
                description: device?.description,
                origin: device?.origin,
                sink: sink?.name ?? null,
                form: sink?.get_form_factor() ?? '',
            };
        }).filter(d => d.device);
    }

    _sync() {
        const slider = this._slider;
        const ready = this._mixer.get_state() === Gvc.MixerControlState.READY;
        const devices = ready ? this._devices() : [];
        const pairs = handsfreePairs(devices);
        const offered = devices.filter(d => isOffered(d) && !pairs.has(d.id));
        const names = outputNames(offered, this._gettext);
        const sink = ready ? this._mixer.get_default_sink() : null;
        const used = sink ? this._mixer.lookup_device_from_stream(sink)?.get_id() : undefined;
        const active = pairs.get(used) ?? used;

        for (const device of devices)
            device.item.visible = offered.includes(device);
        offered.forEach(({id, item, port, description, form}, i) => {
            item.label.text = names[i];
            item.setIcon(outputIcon(port, description, form));
            item.setOrnament(id === active ? PopupMenu.Ornament.CHECK : PopupMenu.Ornament.NONE);
        });
        slider.menuEnabled = offered.length > 1 && !this._calls.active;
        if (!slider.menuEnabled && slider.menu.isOpen)
            slider.menu.close();
    }

    destroy() {
        this._mixerIds.splice(0).forEach(id => this._mixer.disconnect(id));
        this._uncall?.();
        const slider = this._slider;
        if (!slider)
            return;
        this._slider = null;
        this._target.destroy();
        this._gap.destroy();
        delete slider._sync;
        delete slider._setActiveDevice;
        slider.menu._headerTitle.text = this._title;
        // as StreamSlider._addDevice() makes them
        const sink = this._mixer.get_default_sink();
        slider._setActiveDevice(sink ? this._mixer.lookup_device_from_stream(sink)?.get_id() : undefined);
        for (const [id, item] of slider._deviceItems) {
            const device = this._mixer.lookup_output_id(id);
            item.visible = true;
            if (device) {
                item.label.text = device.origin ? `${device.description} – ${device.origin}` : device.description;
                item.setIcon(device.get_gicon());
            }
        }
        slider._sync();
    }
}
