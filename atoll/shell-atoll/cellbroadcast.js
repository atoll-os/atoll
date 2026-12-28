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
// - The two highest levels are at full volume, whatever the alarm's is: atoll-phone's sound policy has a sink of their own
//   for the theme's sound. The others are as loud as an alarm; the policy knows them by the sound's file being named.
// - The whole text can be read. GNOME Shell shows six lines of a notification at most and drops what is after 850
//   characters; a warning has up to 1395, and the last ones may say what to do. A warning is unfolded from the start, as
//   long as it is, with its line breaks, and the list it is in scrolls. A banner does not scroll: it ends with "…" where
//   the screen would, and a tap opens the list. On the lock screen the clock makes room on a low screen (a phone lying
//   on its side).
// - It does not open the phone. While the screen is off and not locked yet it is locked first (wakescreen.js). Where no
//   lock is wanted GNOME leaves the lock screen for whatever wakes it; a warning is shown on it (wakeForWarning()).
// - A tap leaves the warning where it is: cellbroadcastd has no window that would show it again.
// - The titles are Atoll's, translated. cellbroadcastd 0.0.3 has English ones only, and the level is nowhere else in the
//   notification: its category has the same value for two of them.
//
// Which levels come at all is cellbroadcastd's (org.freedesktop.cbd send-notifications, send-notifications-filter), and
// Settings has a page for it. A warning from before, which the shell loads again as it starts, gets its title and stays
// quiet.
import {lockFirst} from './wakescreen.js';

export const APP = 'org.freedesktop.cbd';
export const EVENT = 'message-new-cellbroadcast';
export const RING_S = 10;
// feedbackd plays the sound's file to its end, 3 s
const RING_END_MS = 3000;
const SOUND = 'sounds/freedesktop/stereo/cellbroadcast.oga';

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

// the part of the screen's height a banner's text may take; the rest is for its header, title and margins
const BANNER_TEXT = 0.55;
// more lines than any warning has
const ALL_LINES = 1000;

export class CellBroadcast {
    // tray           Main.messageTray
    // critical       MessageTray.Urgency.CRITICAL
    // gettext        the extension's
    // feedback       {ring(event, important, seconds) => stop()}, feedbackdRinger()
    // wake           turns the screen on, if it is off; opens nothing
    // notifications  org.gnome.desktop.notifications' settings
    // Message        MessageList.Message, the actor every notification is shown with
    // screen         () => {height, low: no room for the clock and a warning}
    // lockClock      () => the lock screen's clock, if there is one
    // layout         Main.layoutManager
    // openList       opens the list of notifications, unless the screen is locked
    constructor({tray, critical, gettext, feedback, wake, notifications, Message, screen, lockClock, layout, openList}) {
        this._tray = tray;
        this._critical = critical;
        this._gettext = gettext;
        this._feedback = feedback;
        this._wake = wake;
        this._notifications = notifications;
        this._openList = openList;
        this._screen = screen;
        this._lockClock = lockClock;
        this._showWhole(Message.prototype);
        this._sources = new Map();
        this._stops = new Set();
        this._loudUntil = 0;
        this._layout = layout;
        this._turned = layout.connect('monitors-changed', () => this.fitLockScreen());
        this._added = tray.connect('source-added', (_tray, source) => this._watch(source));
        for (const source of tray.getSources())
            this._watch(source);
    }

    // a warning is heard in every mode now: for ringscreen, which wakes the screen for the sound
    get loud() {
        return Date.now() < this._loudUntil;
    }

    _watch(source) {
        if (source.policy?.id !== APP || this._sources.has(source))
            return;
        for (const key of ['showInLockScreen', 'detailsInLockScreen'])
            Object.defineProperty(source.policy, key, {configurable: true, get: () => true});
        source.open = () => this._openList();
        this._sources.set(source, [
            source.connect('notification-added', (_source, n) => this._warn(n)),
            source.connect('destroy', () => {
                this._sources.delete(source);
                this.fitLockScreen();
            }),
        ]);
        for (const n of source.notifications)
            this._warn(n);
    }

    // a warning's actor gets the text as it is, and as many lines as it needs
    _showWhole(prototype) {
        const part = this;
        const body = Object.getOwnPropertyDescriptor(prototype, 'body');
        this._restoreBody = () => Object.defineProperty(prototype, 'body', body);
        Object.defineProperty(prototype, 'body', {
            ...body,
            set(text) {
                if (this.notification?.source?.policy?.id !== APP) {
                    body.set.call(this, text);
                    return;
                }
                this._bodyText = text;
                const isBanner = () => this.has_style_class_name('notification-banner');
                // Pango shows a line of every paragraph, however low the label: a banner has only one
                const show = () => this._bodyLabel.setMarkup(
                    (isBanner() ? this._bodyText?.replace(/\n/g, ' ') : this._bodyText) ?? '', this._useBodyMarkup);
                show();
                this.connect('notify::style-class', show);
                // asked for each time the height is: whether this is a banner is known later, and the screen turns
                Object.defineProperty(this._bodyBin.layout_manager, '_expandLines', {
                    configurable: true,
                    get: () => isBanner()
                        ? Math.max(1, part._screen().height * BANNER_TEXT / this._bodyLabel.get_preferred_height(-1)[1])
                        : ALL_LINES,
                });
                this.expand(false);
                this.notify('body');
                // a lock screen is made anew each time
                this.connect('notify::mapped', () => part.fitLockScreen());
            },
        });
    }

    // also when the screen turns
    fitLockScreen() {
        const clock = this._lockClock();
        if (!clock)
            return;
        clock.visible = !(this._sources.size > 0 && this._screen().low);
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
        if (level?.loud)
            this._loudUntil = Date.now() + RING_S * 1000 + RING_END_MS;
        const stop = this._feedback.ring(EVENT, !!level?.loud, level?.loud ? RING_S : -1);
        this._stops.add(stop);
        notification.connect('destroy', () => {
            if (this._stops.delete(stop))
                stop();
        });
    }

    destroy() {
        this._restoreBody();
        this._tray.disconnect(this._added);
        this._layout.disconnect(this._turned);
        for (const [source, ids] of this._sources) {
            ids.forEach(id => source.disconnect(id));
            delete source.policy.showInLockScreen;
            delete source.policy.detailsInLockScreen;
            delete source.open;
        }
        this._sources.clear();
        this.fitLockScreen();
        this._stops.forEach(stop => stop());
        this._stops.clear();
    }
}

// Lights the lock screen, Main.screenShield, without leaving it; nothing while the screen is in use
export function wakeForWarning(shield) {
    if (!shield?.active)
        return;
    lockFirst(shield);
    if (shield.locked) {
        shield._wakeUpScreen();
        return;
    }
    shield._longLightbox.lightOff();
    shield._shortLightbox.lightOff();
    shield.emit('wake-up-screen');
}

// feedbackd on the session @bus, which starts it
export function feedbackdRinger(bus, {Variant, VariantType, FileTest, file_test: fileTest, get_system_data_dirs: dataDirs}) {
    const sound = dataDirs().map(dir => `${dir}/${SOUND}`).find(path => fileTest(path, FileTest.EXISTS));
    const hints = important => {
        if (important)
            return {important: new Variant('b', true)};
        return sound ? {'sound-file': new Variant('s', sound)} : {};
    };
    const call = (method, args, reply) => bus.call('org.sigxcpu.Feedback', '/org/sigxcpu/Feedback', 'org.sigxcpu.Feedback',
        method, args, reply && new VariantType(reply), 0, -1, null);
    return {
        ring(event, important, seconds) {
            const id = call('TriggerFeedback', new Variant('(ssa{sv}i)',
                [APP, event, hints(important), seconds]), '(u)')
                .then(r => r.deepUnpack()[0]);
            id.catch(e => console.warn(`Atoll: no sound for a warning: ${e.message}`));
            return () => id.then(i => call('EndFeedback', new Variant('(u)', [i]), null)).catch(() => {});
        },
    };
}
