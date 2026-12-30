// The sound and the vibration of a calendar event's reminder. GNOME Shell's calendar server shows it as a notification
// without a sound, and on a phone in a pocket nobody sees that. feedbackd plays both as its mode has it (sound,
// vibration, silent), with the event of a new message.
//
// Silent in Do Not Disturb and with the notification sounds of "Reminder Notifications" off in Settings. A notification
// the shell brings back as it starts has been heard already.
export const APP = 'org.gnome.Shell.CalendarServer';
export const EVENT = 'message-new-instant';

export class ReminderFeedback {
    // @tray Main.messageTray; @notifications org.gnome.desktop.notifications' settings; @trigger what is to be heard
    constructor({tray, notifications, trigger}) {
        this._notifications = notifications;
        this._trigger = trigger;
        this._sources = new Map();
        this._tray = tray;
        this._added = tray.connect('source-added', (_tray, source) => this._watch(source));
        for (const source of tray.getSources())
            this._watch(source);
    }

    _watch(source) {
        if (source.policy?.id !== APP || this._sources.has(source))
            return;
        this._sources.set(source, [
            source.connect('notification-added', (_source, n) => {
                if (!n.acknowledged && source.policy.enableSound && this._notifications.get_boolean('show-banners'))
                    this._trigger();
            }),
            source.connect('destroy', () => this._sources.delete(source)),
        ]);
    }

    destroy() {
        this._tray.disconnect(this._added);
        this._sources.forEach((ids, source) => ids.forEach(id => source.disconnect(id)));
        this._sources.clear();
    }
}

// once (-1), through feedbackd on @bus
export function triggerFeedback(bus, Variant) {
    bus.call('org.sigxcpu.Feedback', '/org/sigxcpu/Feedback', 'org.sigxcpu.Feedback', 'TriggerFeedback',
        new Variant('(ssa{sv}i)', [APP, EVENT, {}, -1]), null, 0, -1, null)
        .catch(e => console.warn(`Atoll: no sound for a reminder: ${e.message}`));
}
