// Copied from VibeOS's shell extension (extension/componentsync.js at 772f20d3, with the fix of 29fd2834), GPL-2.0-or-later;
// Copyright 2026 pulpoff and Pascal Garber. Changes for Atoll:
// the log messages say Atoll; an update already under way when the sync starts turns nothing on that the mode leaves off
// and makes no second instance (_guard(), _keepFirst(), atoll-os/atoll#175).

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

// The shell's components (the keyring's password dialog, the automounter, ...) kept to the session mode as it is now.
// GNOME Shell's ComponentManager follows the mode with an async update that loads a component's module before turning
// it on and only then records which ones are on (ui/components.js, _sessionModeUpdated()). The session starts on the
// lock screen: its 'unlock-dialog' mode is pushed while the update for the 'user' mode is still loading. The second
// update compares against the record not yet written and turns nothing off, and whichever finishes last writes the
// record. The keyring's prompter then stays on under the lock screen, and the first program asking for the locked
// keyring opens its dialog there: a modal under the lock screen, holding the grab, every touch going to it (GNOME's
// own lock leaves the keyring off, where a prompt is cancelled at once).
// Here the updates run one at a time; after each, every loaded component the mode does not list is turned off (each
// component's disable() may run twice) and the record is the mode's list. A record written by an update that was
// already under way when the extension came on starts another round.
// Such an update still has its components to make and to turn on, whatever the mode has become since. A component made
// a second time took the first one's place in the manager's table, and the first stayed on where no round reached it,
// with the prompter's name on the bus: password dialogs under the lock screen until the shell ended. So the first
// instance of a component is the one that is kept and turned on, and none is turned on while the mode does not list it.
// The shell's keyring prompter claims org.gnome.keyring.SystemPrompter only the first time it is turned on
// (components/keyring.js, enable()), and the manager does not even load a component while locked. A session that starts
// on the lock screen leaves the name free, D-Bus starts the standalone gcr-prompter for the first program asking, and its
// window waits behind the lock screen until the phone is unlocked, though unlocking has opened the keyring meanwhile.
// So while the mode leaves the keyring off, it is loaded and turned on and off once: the name is the shell's, and its
// prompter, off, cancels each prompt as GNOME's own lock does.
// The keyring's disable() cancels the prompt in progress, but a Shell.KeyringPrompt that has not asked yet ignores a
// cancel (shell-keyring-prompt.c, mode still none): its dialog, made while the keyring was on, opens moments later
// under the lock screen and holds every touch. So the prompt that disable() let go is cancelled once it does ask.
// gnome-keyring D-Bus-starts /usr/libexec/gcr-prompter about three seconds after the shell, before this extension is on.
// It owns the name without allowing replacement, so the shell's request only queues behind it and its window keeps asking
// after the unlock. Its owner is therefore asked to leave (SIGTERM, only for a process named gcr-prompter): the name then
// passes to the shell's queued request. The name is watched for as long as the sync lives, for one that starts later.
const PROMPTER = 'org.gnome.keyring.SystemPrompter';
Gio._promisify(Gio.DBusConnection.prototype, 'call', 'call_finish');

const loadComponent = async name => (await import(`resource:///org/gnome/shell/ui/components/${name}.js`)).Component;

// the session bus, as far as the check needs it; the test stands in for it
const sessionBus = {
    uniqueName: () => Gio.DBus.session.get_unique_name(),

    // appeared(owner) on every owner of the name, now and later; returns the function that stops watching
    watch(name, appeared) {
        const id = Gio.bus_watch_name_on_connection(Gio.DBus.session, name, Gio.BusNameWatcherFlags.NONE,
            (_connection, _name, owner) => appeared(owner), null);
        return () => Gio.bus_unwatch_name(id);
    },

    async pidOf(owner) {
        const reply = await Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus',
            'org.freedesktop.DBus', 'GetConnectionUnixProcessID', new GLib.Variant('(s)', [owner]),
            new GLib.VariantType('(u)'), Gio.DBusCallFlags.NONE, -1, null);
        return reply.deepUnpack()[0];
    },

    async commOf(pid) {
        const [, bytes] = GLib.file_get_contents(`/proc/${pid}/comm`);
        return new TextDecoder().decode(bytes).trim();
    },

    terminate(pid) {
        GLib.spawn_command_line_async(`kill -TERM ${Number(pid)}`);
    },
};

export class ComponentSync {
    // manager: Main.componentManager, mode: Main.sessionMode, load: a component's class by name, bus: see sessionBus
    constructor(manager, mode, load = loadComponent, bus = sessionBus) {
        this._manager = manager;
        this._mode = mode;
        this._load = load;
        this._bus = bus;
        this._unwatch = null;
        this._running = null;
        this._again = false;
        this._destroyed = false;
        // whether each component is on, by name, as far as known: one from before the sync has no entry until it is
        // turned on or off
        this._on = new Map();
        this._guarded = new Map();      // component -> its own enable() and disable()
        this._components = manager._allComponents;
        for (const [name, component] of Object.entries(this._components))
            this._guard(name, component);
        manager._allComponents = this._keepFirst(this._components);
        this._update = manager._sessionModeUpdated;
        manager._sessionModeUpdated = () => this._sync();

        this._enabled = manager._enabledComponents;
        Object.defineProperty(manager, '_enabledComponents', {
            configurable: true,
            enumerable: true,
            get: () => this._enabled,
            set: written => {
                // an update that started under another mode records what that mode lists: what is off is not on
                this._enabled = written.filter(name => this._on.get(name) !== false);
                if (!this._running)
                    this._sync().catch(logError);
                else if (JSON.stringify(this._enabled) !== JSON.stringify(this._wanted()))
                    this._again = true;
            },
        });
        // the shell's first update still loading (nothing recorded yet): a round now would make every component a
        // second time and lose the first, still-on instance. That update's record starts the round instead
        if (this._enabled.length || !this._wanted().length)
            this._sync().catch(logError);
    }

    _wanted() {
        return this._mode.components ?? [];
    }

    // the manager's table, in which the first instance of a component stays. An update that made another one turns on
    // what it made: that is passed on to the first
    _keepFirst(components) {
        return new Proxy(components, {
            set: (target, name, component) => {
                const first = target[name];
                if (first) {
                    component.enable = () => first.enable();
                    return true;
                }
                target[name] = component;
                this._on.set(name, false);
                this._guard(name, component);
                return true;
            },
        });
    }

    // a component's enable() and disable(), whoever calls them: on only while the mode lists it, and once
    _guard(name, component) {
        const {enable, disable} = component;
        this._guarded.set(component, {enable, disable});
        component.enable = () => {
            if (this._on.get(name) || !this._wanted().includes(name))
                return;
            this._on.set(name, true);
            enable.call(component);
        };
        component.disable = () => {
            this._on.set(name, false);
            if (name === 'keyring')
                this._disableKeyring(component, disable);
            else
                disable.call(component);
        };
    }

    // the keyring's own disable(), followed by the dismissal of the prompt it let go (see above)
    _disableKeyring(keyring, disable) {
        // a prompt that is over stays in _currentPrompt, disposed: only one still in progress is there to be dismissed.
        // The prompter counts it as in progress from the program's request on, before it asks (gcr-system-prompter.c)
        const prompt = keyring.prompting ? keyring._currentPrompt : null;
        // a second turn-off under a prompt throws (this._currentPrompt is null, GNOME Shell 51's keyring.js); the
        // manager's update calls this too, and a throw there would leave the rest of its components and its record
        // undone
        try {
            disable.call(keyring);
        } catch (e) {
            logError(e, "Atoll: turning the shell's keyring off");
        }
        if (prompt)
            this._dismiss(keyring, prompt);
    }

    _dismiss(keyring, prompt) {
        const cancel = () => {
            if (!keyring._enabled)
                prompt.cancel();
        };
        const ids = [];
        const done = () => ids.splice(0).forEach(id => prompt.disconnect(id));
        ids.push(prompt.connect('show-password', cancel), prompt.connect('show-confirm', cancel),
            prompt.connect('prompt-close', done));
    }

    // every loaded component the mode does not list, off; the record, what is left of it
    _sweep() {
        const want = this._wanted();
        for (const [name, component] of Object.entries(this._components)) {
            // a component is turned off once, not on every sync: the keyring's disable() throws on a second call while
            // its prompt is still being cancelled (components/keyring.js)
            if (want.includes(name) || this._on.get(name) === false)
                continue;
            // one that fails to turn off keeps none of the others on
            try {
                component.disable();
            } catch (e) {
                logError(e, `Atoll: turning the shell's ${name} off`);
            }
        }
        // not the mode's list: a mode set during the round has components that only the next round turns on
        this._enabled = this._enabled.filter(name => want.includes(name));
    }

    // the keyring's prompter on the bus while the mode leaves it off (see above)
    async _claimPrompter() {
        if (this._wanted().includes('keyring'))
            return;
        let keyring = this._manager._allComponents.keyring;
        if (!keyring) {
            const Component = await this._load('keyring');
            if (this._destroyed)
                return;
            keyring = this._manager._allComponents.keyring ??= new Component();
        }
        if (keyring._registered === false && !this._wanted().includes('keyring')) {
            // its own enable(): the guard's does nothing in this mode
            this._guarded.get(keyring).enable.call(keyring);
            keyring.disable();
        }
    }

    // from the first time the keyring was turned on (its request for the name is made), every owner of the name that is
    // not the shell's is a standalone prompter to end
    _guardPrompter() {
        if (this._unwatch || this._manager._allComponents.keyring?._registered !== true)
            return;
        this._unwatch = this._bus.watch(PROMPTER, owner => {
            this._evict(owner).catch(e => logError(e, 'Atoll: the standalone keyring prompter'));
        });
    }

    async _evict(owner) {
        if (!owner || owner === this._bus.uniqueName())
            return;
        const pid = await this._bus.pidOf(owner);
        // never end anything but the prompter itself
        if ((await this._bus.commOf(pid)) === 'gcr-prompter')
            this._bus.terminate(pid);
    }

    _sync() {
        if (this._running) {
            this._again = true;
            return this._running;
        }
        this._running = (async () => {
            try {
                do {
                    this._again = false;
                    // eslint-disable-next-line no-await-in-loop
                    await this._update.call(this._manager);
                    // destroyed meanwhile: the manager is on its own again
                    if (this._destroyed)
                        return;
                    this._sweep();
                    // eslint-disable-next-line no-await-in-loop
                    await this._claimPrompter().catch(e => logError(e, "Atoll: the keyring's prompter"));
                    if (!this._destroyed)
                        this._guardPrompter();
                } while (this._again && !this._destroyed);
            } finally {
                this._running = null;
            }
        })();
        return this._running;
    }

    destroy() {
        this._destroyed = true;
        this._unwatch?.();
        this._unwatch = null;
        for (const component of this._guarded.keys()) {
            delete component.enable;
            delete component.disable;
        }
        this._guarded.clear();
        this._manager._allComponents = this._components;
        const enabled = this._enabled;
        delete this._manager._enabledComponents;
        this._manager._enabledComponents = enabled;
        delete this._manager._sessionModeUpdated;
    }
}
