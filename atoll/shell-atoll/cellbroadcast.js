// The warnings the mobile network sends to every phone in an area (Cell Broadcast; DE-Alert in Germany). cellbroadcastd
// takes them from ModemManager and hands them to the shell as notifications like any other: a banner that goes after
// some seconds, without a sound, with the text hidden on the lock screen, and nothing at all in Do Not Disturb. This
// part makes warnings of them.
//
// - The text is on the lock screen, whatever GNOME's settings for other notifications say. It is meant for everybody.
// - The three highest levels turn the screen on and stay until somebody takes them away, also in Do Not Disturb.
// - feedbackd plays its event for them (message-new-cellbroadcast). The two highest levels are heard in its Vibrate and
//   Silent modes and in Do Not Disturb too, for RING_S seconds or until the warning is gone. The others follow the mode.
//   feedbackd lets an app do that which its key allow-important names: atoll-phone's gschema.override does, and it has
//   the sound, which no package of Debian's has.
// - A tap leaves the warning where it is: cellbroadcastd has no window that would show it again.
// - The titles are Atoll's, translated. cellbroadcastd 0.0.3 has English ones only, and the level is nowhere else in the
//   notification: its category has the same value for two of them.
//
// Which levels come at all is cellbroadcastd's (org.freedesktop.cbd send-notifications, send-notifications-filter), and
// Settings has a page for it. A warning from before, which the shell loads again as it starts, gets its title and stays
// quiet.
export const APP = 'org.freedesktop.cbd';
export const EVENT = 'message-new-cellbroadcast';
export const RING_S = 10;

// for xgettext; the part gets the extension's gettext
const N_ = s => s;

// cellbroadcastd's title: ours, whether it wakes and stays, whether it is heard in the silent modes
const LEVELS = {
    'Nation Wide Alert': {title: N_('Emergency Alert'), urgent: true, loud: true},
    'Extreme Danger Alert': {title: N_('Extreme Danger'), urgent: true, loud: true},
    'Severe Danger Alert': {title: N_('Severe Danger'), urgent: true},
    'Public Savety Alert': {title: N_('Safety Information')},
    // as 0.0.3's successor spells it
    'Public Safety Alert': {title: N_('Safety Information')},
    'Amber Alert': {title: N_('Child Abduction')},
    'Test Alert': {title: N_('Test Alert')},
};

export class CellBroadcast {
    // tray           Main.messageTray
    // critical       MessageTray.Urgency.CRITICAL
    // gettext        the extension's
    // feedback       {ring(event, important, seconds) => stop()}, feedbackdRinger()
    // wake           turns the screen on, if it is locked
    // notifications  org.gnome.desktop.notifications' settings
    constructor({tray, critical, gettext, feedback, wake, notifications}) {
        this._tray = tray;
        this._critical = critical;
        this._gettext = gettext;
        this._feedback = feedback;
        this._wake = wake;
        this._notifications = notifications;
        this._sources = new Map();
        this._stops = new Set();
        this._added = tray.connect('source-added', (_tray, source) => this._watch(source));
        for (const source of tray.getSources())
            this._watch(source);
    }

    _watch(source) {
        if (source.policy?.id !== APP || this._sources.has(source))
            return;
        for (const key of ['showInLockScreen', 'detailsInLockScreen'])
            Object.defineProperty(source.policy, key, {configurable: true, get: () => true});
        source.open = () => {};
        this._sources.set(source, [
            source.connect('notification-added', (_source, n) => this._warn(n)),
            source.connect('destroy', () => this._sources.delete(source)),
        ]);
        for (const n of source.notifications)
            this._warn(n);
    }

    _warn(notification) {
        const level = LEVELS[notification.title];
        if (level)
            notification.title = this._gettext(level.title);
        notification.resident = true;
        if (notification.acknowledged)
            return;
        if (level?.urgent) {
            notification.urgency = this._critical;
            this._wake();
        }
        if (!level?.loud && !this._notifications.get_boolean('show-banners'))
            return;
        const stop = this._feedback.ring(EVENT, !!level?.loud, level?.loud ? RING_S : -1);
        this._stops.add(stop);
        notification.connect('destroy', () => {
            if (this._stops.delete(stop))
                stop();
        });
    }

    destroy() {
        this._tray.disconnect(this._added);
        for (const [source, ids] of this._sources) {
            ids.forEach(id => source.disconnect(id));
            delete source.policy.showInLockScreen;
            delete source.policy.detailsInLockScreen;
            delete source.open;
        }
        this._sources.clear();
        this._stops.forEach(stop => stop());
        this._stops.clear();
    }
}

// feedbackd on the session @bus, which starts it
export function feedbackdRinger(bus, {Variant, VariantType}) {
    const call = (method, args, reply) => bus.call('org.sigxcpu.Feedback', '/org/sigxcpu/Feedback', 'org.sigxcpu.Feedback',
        method, args, reply && new VariantType(reply), 0, -1, null);
    return {
        ring(event, important, seconds) {
            const id = call('TriggerFeedback', new Variant('(ssa{sv}i)',
                [APP, event, important ? {important: new Variant('b', true)} : {}, seconds]), '(u)')
                .then(r => r.deepUnpack()[0]);
            id.catch(e => console.warn(`Atoll: no sound for a warning: ${e.message}`));
            return () => id.then(i => call('EndFeedback', new Variant('(u)', [i]), null)).catch(() => {});
        },
    };
}
