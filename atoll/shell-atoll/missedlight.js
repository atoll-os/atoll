// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
//
// The notification light: it blinks while the screen is off and a notification waits that nobody has seen.
//
// feedbackd has the light and its event for this, message-missed-notification; how it blinks is in feedbackd's theme of
// the phone. This part says when. A notification that comes while the lock screen is up counts as not seen, also when
// it lights the screen: the light starts as the screen goes off again. The next touch or key is somebody who is there, and
// ends it for good, as unlocking does; so does the last waiting notification going away. Nothing in Do Not Disturb,
// nothing for notifications of low urgency or of apps kept off the lock screen, and nothing at the ear, where the screen is off in a call.
//
// The key notification-light (org.gnome.shell.extensions.atoll) is off by default. The package of a phone that has a
// light made for this turns it on: on others feedbackd's theme takes the camera's flash.
export const NOTIFICATION_LIGHT_KEY = 'notification-light';
const APP = 'org.gnome.Shell';
const EVENT = 'message-missed-notification';

export class MissedLight {
    // shield         Main.screenShield: active, active-changed
    // tray           Main.messageTray
    // low            MessageTray.Urgency.LOW
    // panel          a DisplayPanel, destroyed with this part
    // settings       Atoll's
    // notifications  org.gnome.desktop.notifications' settings
    // atEar          () => the screen is dark because the phone is at the ear
    // onceUsed       (callback) => cancel: callback at the next touch or key
    // blink          () => stop(): the light, feedbackdLight()
    constructor({shield, tray, low, panel, settings, notifications, atEar = () => false, onceUsed, blink}) {
        this._shield = shield;
        this._tray = tray;
        this._low = low;
        this._panel = panel;
        this._settings = settings;
        this._notifications = notifications;
        this._atEar = atEar;
        this._onceUsed = onceUsed;
        this._blink = blink;
        this._waiting = new Map();      // a notification nobody has seen, and its handler
        this._sources = new Map();
        this._cancelUsed = null;
        this._stop = null;
        this._unwatch = panel.onChanged(() => this._sync());
        this._ids = [
            [shield, shield.connect('active-changed', () => shield.active || this._seen())],
            [settings, settings.connect(`changed::${NOTIFICATION_LIGHT_KEY}`, () => this._sync())],
            [notifications, notifications.connect('changed::show-banners', () => this._sync())],
            [tray, tray.connect('source-added', (_tray, source) => this._watch(source))],
        ];
        for (const source of tray.getSources())
            this._watch(source);
    }

    _watch(source) {
        if (this._sources.has(source))
            return;
        this._sources.set(source, [
            source.connect('notification-added', (_source, n) => this._came(source, n)),
            source.connect('destroy', () => this._sources.delete(source)),
        ]);
    }

    _came(source, notification) {
        // an app that the user keeps off the lock screen does not show there that anything waits, so neither does the light
        if (!this._shield.active || !source.policy.showInLockScreen || notification.urgency === this._low || this._waiting.has(notification))
            return;
        this._waiting.set(notification, notification.connect('destroy', () => {
            this._waiting.delete(notification);
            this._sync();
        }));
        this._cancelUsed ??= this._onceUsed(() => {
            this._cancelUsed = null;
            this._seen();
        });
        this._sync();
    }

    _seen() {
        this._cancelUsed?.();
        this._cancelUsed = null;
        for (const [notification, id] of this._waiting)
            notification.disconnect(id);
        this._waiting.clear();
        this._sync();
    }

    _sync() {
        const on = this._waiting.size > 0 && this._panel.isOff() && !this._atEar() &&
            this._settings.get_boolean(NOTIFICATION_LIGHT_KEY) && this._notifications.get_boolean('show-banners');
        if (on === !!this._stop)
            return;
        if (on) {
            this._stop = this._blink();
        } else {
            this._stop();
            this._stop = null;
        }
    }

    destroy() {
        this._seen();
        this._unwatch();
        for (const [object, id] of this._ids)
            object.disconnect(id);
        for (const [source, ids] of this._sources)
            ids.forEach(id => source.disconnect(id));
        this._sources.clear();
        this._panel.destroy?.();
    }
}

// feedbackd on the session @bus, which starts it: the event goes on until it is ended
export function feedbackdLight(bus, {Variant, VariantType}) {
    const call = (method, args, reply) => bus.call('org.sigxcpu.Feedback', '/org/sigxcpu/Feedback', 'org.sigxcpu.Feedback',
        method, args, reply && new VariantType(reply), 0, -1, null);
    return () => {
        const id = call('TriggerFeedback', new Variant('(ssa{sv}i)', [APP, EVENT, {}, 0]), '(u)')
            .then(r => r.deepUnpack()[0]);
        id.catch(e => console.warn(`Atoll: no notification light: ${e.message}`));
        return () => id.then(i => call('EndFeedback', new Variant('(u)', [i]), null)).catch(() => {});
    };
}
