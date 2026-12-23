// Where sound plays, one button for each output, under the volume slider of the quick settings: the one in use is
// highlighted, a tap on another one takes the sound there. The row is there only while there is a choice.
//
// GNOME's slider has that list too, behind a small arrow. On a phone it does not do as it is:
// - it offers the earpiece, always: that port belongs to the card's voice call profiles, has no jack to say it is not
//   there, and choosing it takes the card out of the profile media plays in (read on a OnePlus 6T, 2026-12-23);
// - what sound plays on now shows only after opening it, and choosing takes two taps, the first on a small target.
// So the row takes the arrow's place while this part runs. The outputs are still those of the slider's list (it leaves out
// ports nothing is plugged into), and the choice is GNOME's own (change_output(): the default sink, which streams that
// play follow).
//
// In a call the row is gone: earpiece, loudspeaker or headset is Calls' choice then.
import Atk from 'gi://Atk';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gvc from 'gi://Gvc';
import Meta from 'gi://Meta';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {SystemIndicator} from 'resource:///org/gnome/shell/ui/quickSettings.js';

import {ROLE_SINK} from './rolevolumes.js';

const COLUMNS = 2;
const SPACING = 12;      // the quick settings' own, px
const EARPIECE = /\b(earpiece|handset)\b/i;
// sinks of a device of its own: its name says more than its port's
const EXTERNAL = /^(bluez_output\.|alsa_output\.usb-)/;
// the names ALSA's use case files and PulseAudio give the ports of a phone, in English
const PORT_NAMES = ['Speaker', 'Headphones', 'Headset'];
const _ = s => s;       // marks a string for the catalogue
export const NAMES = {Speaker: _('Speaker'), Headphones: _('Headphones'), Headset: _('Headset')};

// What to call each of @devices, [{description, origin, sink}] (sink: its sink's name, or null). The phone's own outputs by
// their port ("Speaker"), a headset by its name, and both where that is not enough to tell two apart.
export function outputNames(devices, translate = s => s) {
    const port = d => PORT_NAMES.includes(d.description) ? translate(NAMES[d.description]) : d.description;
    const short = devices.map(d => (EXTERNAL.test(d.sink ?? '') && d.origin) || port(d) || d.origin || '');
    return devices.map((d, i) => {
        if (!d.origin || !d.description || short.filter(name => name === short[i]).length < 2)
            return short[i];
        return `${port(d)} – ${d.origin}`;
    });
}

// Whether an output is one to choose for media: PORT its port's name, SINK its sink's
export function isOffered({port, description, sink}) {
    return !ROLE_SINK.test(sink ?? '') && !EARPIECE.test(port ?? '') && !EARPIECE.test(description ?? '');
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

// The buttons in rows of two, all as wide, where every name has room there; else one under the other. Decided at each layout,
// so larger text or a turned screen needs nothing else.
const OutputsLayout = GObject.registerClass(class OutputsLayout extends Clutter.LayoutManager {
    _init() {
        super._init();
        this._width = 0;        // the row's, when it was last placed: the grid asks for the height without one
        this._laterId = 0;
    }

    _plan(container, width) {
        const children = container.get_children().filter(c => c.visible);
        const half = Math.floor((width - SPACING * (COLUMNS - 1)) / COLUMNS);
        const columns = width <= 0 || children.every(c => c.child.get_preferred_width(-1)[1] <= half) ? COLUMNS : 1;
        const height = Math.max(0, ...children.map(c => c.get_preferred_height(-1)[1]));
        return {children, columns, height, width: columns === 1 ? width : half};
    }

    vfunc_get_preferred_width(container) {
        const widest = Math.max(0, ...container.get_children().map(c => c.get_preferred_width(-1)[1]));
        return [0, widest * COLUMNS + SPACING * (COLUMNS - 1)];
    }

    vfunc_get_preferred_height(container, forWidth) {
        const {children, columns, height} = this._plan(container, forWidth > 0 ? forWidth : this._width);
        const rows = Math.ceil(children.length / columns);
        const all = rows ? rows * height + (rows - 1) * SPACING : 0;
        return [all, all];
    }

    vfunc_allocate(container, box) {
        const full = box.get_width();
        if (full !== this._width) {
            this._width = full;
            // the height was told for another width: once more, before this frame shows
            this._laterId ||= global.compositor.get_laters().add(Meta.LaterType.BEFORE_REDRAW, () => {
                this._laterId = 0;
                this.layout_changed();
                return false;
            });
        }
        const {children, columns, height, width} = this._plan(container, full);
        const rtl = container.text_direction === Clutter.TextDirection.RTL;
        const childBox = new Clutter.ActorBox();
        children.forEach((child, i) => {
            const x = i % columns * (width + SPACING);
            childBox.set_origin(box.x1 + (rtl ? full - x - width : x), box.y1 + Math.floor(i / columns) * (height + SPACING));
            childBox.set_size(width, height);
            child.allocate(childBox);
        });
    }

    stop() {
        if (this._laterId)
            global.compositor.get_laters().remove(this._laterId);
        this._laterId = 0;
    }
});

export class Outputs {
    // @mixer: the shell's Gvc.MixerControl; @quickSettings: the panel's, with its volume slider; @calls: ModemCalls;
    // @gettext: the extension's
    constructor({mixer, quickSettings, calls, gettext}) {
        this._mixer = mixer;
        this._calls = calls;
        this._gettext = gettext;
        this._slider = quickSettings._volumeOutput?._output;
        this._shown = [];       // [{id, name, button}]
        this._mixerIds = [];
        if (!this._slider?._deviceItems || !this._slider._sync) {
            console.error('Atoll: outputs: not the volume slider this was made for; left as it is');
            return;
        }
        // the row has what the arrow opens
        this._slider._sync = function () {
            Object.getPrototypeOf(this)._sync.call(this);
            this.menuEnabled = false;
        };
        this._slider._sync();

        this._layout = new OutputsLayout();
        this.row = new St.Widget({
            layout_manager: this._layout,
            accessible_role: Atk.Role.PANEL,
            accessible_name: gettext('Sound Output'),
            x_expand: true,
            visible: false,
        });
        this._indicator = new SystemIndicator();
        this._indicator.quickSettingsItems.push(this.row);
        this._idle = this._parentId = 0;
        if (this._slider.get_parent())
            this._add(quickSettings);
        else
            this._addWithSlider(quickSettings);

        // after the slider's own handlers, which keep the list
        this._mixerIds = ['output-added', 'output-removed', 'active-output-update', 'default-sink-changed', 'state-changed']
            .map(signal => mixer.connect(signal, () => this._sync()));
        this._uncall = calls.onChanged(() => this._sync());
        this._sync();
    }

    // At the session's start the mixer is there a moment before the shell puts the slider into the grid. The signal comes in
    // the middle of that, with the shell's other items still to follow: the row goes in once, when it is done
    _addWithSlider(quickSettings) {
        this._parentId = this._slider.connect('parent-set', () => {
            this._slider.disconnect(this._parentId);
            this._parentId = 0;
            this._idle = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this._idle = 0;
                if (this._slider.get_parent())
                    this._add(quickSettings);
                return GLib.SOURCE_REMOVE;
            });
        });
    }

    _add(quickSettings) {
        quickSettings.addExternalIndicator(this._indicator, COLUMNS);
        this._slider.get_parent().set_child_above_sibling(this.row, this._slider);
    }

    _devices() {
        if (this._mixer.get_state() !== Gvc.MixerControlState.READY)
            return [];
        return [...this._slider._deviceItems.keys()].map(id => {
            const device = this._mixer.lookup_output_id(id);
            const sink = device && this._mixer.lookup_stream_id(device.stream_id);
            return device && {
                id,
                port: device.port_name,
                description: device.description,
                origin: device.origin,
                sink: sink?.name ?? null,
                form: sink?.get_form_factor() ?? '',
            };
        }).filter(d => d && isOffered(d));
    }

    _sync() {
        const devices = this._devices();
        const names = outputNames(devices, this._gettext);
        if (devices.length !== this._shown.length ||
            devices.some(({id}, i) => id !== this._shown[i].id || names[i] !== this._shown[i].name))
            this._fill(devices, names);
        const sink = this._mixer.get_default_sink();
        const active = sink ? this._mixer.lookup_device_from_stream(sink)?.get_id() : undefined;
        for (const {id, button} of this._shown) {
            button.checked = id === active;
            if (button.checked)
                button.add_accessible_state(Atk.StateType.CHECKED);
            else
                button.remove_accessible_state(Atk.StateType.CHECKED);
        }
        this.row.visible = devices.length > 1 && !this._calls.active;
    }

    _fill(devices, names) {
        this.row.destroy_all_children();
        this._shown = devices.map(({id, port, description, form}, i) => {
            const button = this._button(names[i], outputIcon(port, description, form));
            button.connect('clicked', () => {
                const output = this._mixer.lookup_output_id(id);
                if (output && !button.checked)
                    this._mixer.change_output(output);
            });
            this.row.add_child(button);
            return {id, name: names[i], button};
        });
    }

    // GNOME's look of a tile: its height is 48 px, and more with larger text
    _button(name, iconName) {
        const box = new St.BoxLayout({x_expand: true});
        box.add_child(new St.Icon({style_class: 'quick-toggle-icon', icon_name: iconName, y_align: Clutter.ActorAlign.CENTER}));
        const label = new St.Label({
            text: name, style_class: 'quick-toggle-title', x_expand: true, x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.CENTER,
        });
        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        box.add_child(label);
        return new St.Button({
            style_class: 'quick-toggle button',
            style: 'min-width: 0;',
            accessible_role: Atk.Role.RADIO_BUTTON,
            accessible_name: name,
            can_focus: true,
            x_expand: true,
            child: box,
        });
    }

    destroy() {
        this._mixerIds.splice(0).forEach(id => this._mixer.disconnect(id));
        this._uncall?.();
        if (this._parentId)
            this._slider.disconnect(this._parentId);
        if (this._idle)
            GLib.source_remove(this._idle);
        this._idle = this._parentId = 0;
        this._layout?.stop();
        this.row?.destroy();
        this._indicator?.destroy();
        this.row = null;
        if (this._slider && Object.hasOwn(this._slider, '_sync')) {
            delete this._slider._sync;
            this._slider._sync();
        }
    }
}
