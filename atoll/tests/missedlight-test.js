// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
//
// missedlight.sh's test: when shell-atoll/missedlight.js has the notification light on.
//   A  a notification with the screen off: on, until the screen is lit; off again: on again
//   B  a touch or a key: off for good, and the next notification counts anew
//   C  unlocked: off; a notification while the phone is in use: nothing
//   D  the notifications go away one after the other: off with the last one
//   E  low urgency, Do Not Disturb, an app kept off the lock screen, at the ear, the key off: nothing
//   F  a source that was there before the part, and one that comes later
//   G  destroy(): off, and nothing is left connected
//   H  feedbackdLight(): the event with no end, and its end by the number feedbackd gave
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

import {MissedLight, NOTIFICATION_LIGHT_KEY, feedbackdLight} from '../shell-atoll/missedlight.js';

let failures = 0;
function check(name, ok, detail = '') {
    print(`TEST ${ok ? 'PASS' : 'FAIL'} ${name} ${ok ? '' : detail}`);
    if (!ok)
        failures++;
}

const LOW = 0, NORMAL = 1;
class Emitter {
    handlers = new Map();
    next = 1;
    connect(name, callback) {
        this.handlers.set(this.next, {name, callback});
        return this.next++;
    }
    disconnect(id) {
        if (!this.handlers.delete(id))
            throw new Error(`no handler ${id}`);
    }
    emit(name, ...args) {
        for (const h of [...this.handlers.values()].filter(x => x.name === name))
            h.callback(this, ...args);
    }
}

const settings = new Gio.Settings({schema_id: 'org.gnome.shell.extensions.atoll'});
const notifications = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
const set = (object, key, value) => {
    object.set_boolean(key, value);
    for (let i = 0; i < 20; i++)
        GLib.MainContext.default().iteration(false);
};

function rig() {
    const t = {ear: false, on: 0, started: 0, used: null, off: true, changed: new Set(), sources: [], destroyed: false};
    t.shield = Object.assign(new Emitter(), {active: true});
    t.tray = Object.assign(new Emitter(), {getSources: () => t.sources});
    t.source = () => {
        const source = Object.assign(new Emitter(), {policy: {showInLockScreen: true}});
        t.sources.push(source);
        t.tray.emit('source-added', source);
        return source;
    };
    t.first = t.source();
    t.notify = (source = t.first, urgency = NORMAL) => {
        const n = Object.assign(new Emitter(), {urgency});
        source.emit('notification-added', n);
        return n;
    };
    t.screen = lit => {
        t.off = !lit;
        t.changed.forEach(h => h());
    };
    t.touch = () => {
        const used = t.used;
        t.used = null;
        used?.();
    };
    t.unlock = active => {
        t.shield.active = active;
        t.shield.emit('active-changed');
    };
    t.part = new MissedLight({
        shield: t.shield, tray: t.tray, low: LOW, settings, notifications,
        panel: {
            isOff: () => t.off,
            onChanged: h => t.changed.add(h) && (() => t.changed.delete(h)),
            destroy: () => (t.destroyed = true),
        },
        atEar: () => t.ear,
        onceUsed: callback => {
            t.used = callback;
            return () => (t.used = null);
        },
        blink: () => {
            t.on++;
            t.started++;
            return () => t.on--;
        },
    });
    return t;
}

check('off by default', !settings.get_boolean(NOTIFICATION_LIGHT_KEY));
let t = rig();
t.notify();
check('E the key off: nothing', t.on === 0);
set(settings, NOTIFICATION_LIGHT_KEY, true);
check('E the key turned on while one waits: on', t.on === 1);
t.part.destroy();

t = rig();
const first = t.notify();
check('A the screen is off: on', t.on === 1);
t.screen(true);
check('A lit by the notification: off', t.on === 0);
t.notify();
check('A another one while it is lit: still off', t.on === 0);
t.screen(false);
check('A the screen goes off again: on', t.on === 1);
t.touch();
check('B touched: off', t.on === 0);
t.screen(true);
t.screen(false);
check('B the screen on and off after it: stays off', t.on === 0);
first.emit('destroy');
t.notify();
check('B the next notification: on', t.on === 1 && t.used !== null);
t.unlock(false);
check('C unlocked: off, no watch left', t.on === 0 && t.used === null);
t.notify();
t.unlock(true);
t.screen(false);
check('C came while the phone was in use: nothing', t.on === 0);

const [one, two] = [t.notify(), t.notify()];
one.emit('destroy');
check('D one of two is gone: on', t.on === 1);
two.emit('destroy');
check('D the last one is gone: off', t.on === 0);

t.touch();
t.notify(t.first, LOW);
check('E low urgency: nothing', t.on === 0);
t.first.policy.showInLockScreen = false;
t.notify();
check('E an app kept off the lock screen: nothing', t.on === 0);
t.first.policy.showInLockScreen = true;
set(notifications, 'show-banners', false);
t.notify();
check('E Do Not Disturb: nothing', t.on === 0);
set(notifications, 'show-banners', true);
check('E Do Not Disturb over, it still waits: on', t.on === 1);
t.screen(true);
t.ear = true;
t.screen(false);
check('E at the ear: nothing', t.on === 0);
t.ear = false;
t.touch();

const later = t.source();
t.notify(later);
check('F a source that came later: on', t.on === 1);
later.emit('destroy');
later.handlers.clear();
t.sources.pop();
t.part.destroy();
check('G destroyed: off', t.on === 0 && t.destroyed && t.used === null);
check('G nothing is left connected', [t.shield, t.tray, t.first].every(o => o.handlers.size === 0) && t.changed.size === 0);
t.notify();
check('G nothing happens after it', t.on === 0);

const calls = [];
const bus = {call: (_name, _path, _iface, method, args, ..._rest) => {
    calls.push([method, args.recursiveUnpack()]);
    return Promise.resolve(new GLib.Variant('(u)', [7]));
}};
const stop = feedbackdLight(bus, GLib)();
stop();
await new Promise(done => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 20, () => done() ?? GLib.SOURCE_REMOVE));
check('H the event, then its end', JSON.stringify(calls) ===
    '[["TriggerFeedback",["org.gnome.Shell","message-missed-notification",{},0]],["EndFeedback",[7]]]', JSON.stringify(calls));

print(failures ? `${failures} failed` : 'all passed');
System.exit(failures ? 1 : 0);
