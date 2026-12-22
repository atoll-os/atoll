// shell-atoll/onlineaccounts.js against a stand-in goa-daemon on the test's own bus and a stand-in lock screen.
// onlineaccounts.sh runs it.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

import {AccountRecheck} from '../shell-atoll/onlineaccounts.js';

const SETTLE = 200;
const ACTIVATED = GLib.getenv('ATOLL_TEST_ACTIVATED');

let failures = 0;
function check(name, ok, detail = '') {
    print(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
    if (!ok)
        failures++;
}
const sleep = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

class Shield {
    constructor(locked) {
        this.locked = locked;
        this.handlers = new Map();
        this._next = 1;
    }

    connect(_signal, handler) {
        this.handlers.set(this._next, handler);
        return this._next++;
    }

    disconnect(id) {
        this.handlers.delete(id);
    }

    set(locked) {
        this.locked = locked;
        [...this.handlers.values()].forEach(h => h());
    }
}

// The stand-in: an ObjectManager and, per account, EnsureCredentials, which refuses the accounts in `refused`
const MANAGER = `<node><interface name="org.freedesktop.DBus.ObjectManager">
<method name="GetManagedObjects"><arg type="a{oa{sa{sv}}}" direction="out"/></method></interface></node>`;
const ACCOUNT = `<node><interface name="org.gnome.OnlineAccounts.Account">
<method name="EnsureCredentials"><arg type="i" direction="out"/></method></interface></node>`;

class Goa {
    constructor(flags, refused = []) {
        this.calls = [];
        this.listed = 0;
        this.bus = Gio.DBusConnection.new_for_address_sync(GLib.getenv('DBUS_SESSION_BUS_ADDRESS'),
            Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, null, null);
        this.exported = [];
        const manager = Gio.DBusExportedObject.wrapJSObject(MANAGER, {
            GetManagedObjects: () => {
                this.listed++;
                const objects = {
                    '/org/gnome/OnlineAccounts/Manager': {'org.gnome.OnlineAccounts.Manager': {}},
                };
                for (const [id, flag] of Object.entries(flags)) {
                    objects[`/org/gnome/OnlineAccounts/Accounts/${id}`] = {
                        'org.gnome.OnlineAccounts.Account': {AttentionNeeded: new GLib.Variant('b', flag)},
                    };
                }
                return objects;
            },
        });
        manager.export(this.bus, '/org/gnome/OnlineAccounts');
        this.exported.push(manager);
        for (const id of Object.keys(flags)) {
            const account = Gio.DBusExportedObject.wrapJSObject(ACCOUNT, {
                EnsureCredentials: () => {
                    this.calls.push(id);
                    if (refused.includes(id))
                        throw new Gio.IOErrorEnum({code: Gio.IOErrorEnum.PERMISSION_DENIED, message: 'refused'});
                    return 0;
                },
            });
            account.export(this.bus, `/org/gnome/OnlineAccounts/Accounts/${id}`);
            this.exported.push(account);
        }
    }

    async start() {
        await new Promise(resolve => {
            this.owner = Gio.bus_own_name_on_connection(this.bus, 'org.gnome.OnlineAccounts',
                Gio.BusNameOwnerFlags.NONE, resolve, null);
        });
        return this;
    }

    async stop() {
        Gio.bus_unown_name(this.owner);
        this.exported.forEach(e => e.unexport());
        this.bus.flush_sync(null);
        this.bus.close_sync(null);
        await sleep(100);
    }

    get asked() {
        return [...this.calls].sort().join(' ');
    }
}

const FLAGS = {account_1: true, account_2: false, account_3: true};

async function main() {
    // goa-daemon not running: not started
    let shield = new Shield(false);
    let part = new AccountRecheck({shield, settleMs: SETTLE});
    await sleep(SETTLE + 500);
    check('goa-daemon is not started for this', !GLib.file_test(ACTIVATED, GLib.FileTest.EXISTS));
    part.destroy();

    // the phone: locked at start, checked after the first unlock only
    let goa = await new Goa(FLAGS, ['account_1']).start();
    shield = new Shield(true);
    part = new AccountRecheck({shield, settleMs: SETTLE});
    await sleep(SETTLE * 3);
    check('nothing is asked while locked', goa.listed === 0 && goa.calls.length === 0, `${goa.listed} ${goa.asked}`);
    shield.set(false);
    await sleep(SETTLE / 4);
    check('not at once after the unlock', goa.listed === 0, `${goa.listed}`);
    await sleep(SETTLE * 3);
    check('the accounts that need attention are checked, also after one is refused, the others not',
        goa.asked === 'account_1 account_3', goa.asked);
    shield.set(true);
    shield.set(false);
    await sleep(SETTLE * 3);
    check('a later unlock does not ask again', goa.calls.length === 2 && goa.listed === 1,
        `${goa.listed} ${goa.asked}`);
    check('the lock screen is not followed any more', shield.handlers.size === 0, `${shield.handlers.size}`);
    part.destroy();
    await goa.stop();

    // locked again before the wait is over: the next unlock
    goa = await new Goa(FLAGS).start();
    shield = new Shield(true);
    part = new AccountRecheck({shield, settleMs: SETTLE});
    shield.set(false);
    await sleep(SETTLE / 4);
    shield.set(true);
    await sleep(SETTLE * 3);
    check('locked again before the wait is over: nothing', goa.listed === 0, `${goa.listed}`);
    shield.set(false);
    await sleep(SETTLE * 3);
    check('and checked after the next unlock', goa.asked === 'account_1 account_3', goa.asked);
    part.destroy();
    await goa.stop();

    // a computer whose session starts unlocked, and a shell without a lock screen
    for (const [name, make] of [['unlocked at start', () => new Shield(false)], ['no lock screen', () => null]]) {
        goa = await new Goa(FLAGS).start();
        part = new AccountRecheck({shield: make(), settleMs: SETTLE});
        await sleep(SETTLE * 3);
        check(`${name}: checked`, goa.asked === 'account_1 account_3', goa.asked);
        part.destroy();
        await goa.stop();
    }

    // destroyed during the wait, and locked
    goa = await new Goa(FLAGS).start();
    shield = new Shield(false);
    part = new AccountRecheck({shield, settleMs: SETTLE});
    let ran = false;
    part._recheck = async () => {
        ran = true;
    };
    part.destroy();
    const locked = new Shield(true);
    new AccountRecheck({shield: locked, settleMs: SETTLE}).destroy();
    locked.set(false);
    await sleep(SETTLE * 3);
    check('destroyed: nothing is asked, and no timer is left', goa.listed === 0 && !ran, `${goa.listed} ${ran}`);
    check('destroyed: the lock screen is let go', shield.handlers.size + locked.handlers.size === 0);
    await goa.stop();

    // the control: a call that may start it does, so the first check above says something
    Gio.DBus.session.call('org.gnome.OnlineAccounts', '/org/gnome/OnlineAccounts',
        'org.freedesktop.DBus.ObjectManager', 'GetManagedObjects', null, null, Gio.DBusCallFlags.NONE, 2000, null, null);
    await sleep(1000);
    check('control: the test bus can activate the name', GLib.file_test(ACTIVATED, GLib.FileTest.EXISTS));
}

const loop = new GLib.MainLoop(null, false);
main().then(() => loop.quit()).catch(e => {
    printerr(`${e}\n${e.stack}`);
    failures++;
    loop.quit();
});
loop.run();
print(failures ? `${failures} FAILED` : 'all ok');
System.exit(failures ? 1 : 0);
