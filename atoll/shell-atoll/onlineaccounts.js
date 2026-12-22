// GNOME Online Accounts tells the person itself when an account needs attention: goa-daemon posts "Account Action
// Required" as an account's AttentionNeeded turns true, withdraws it once no account needs attention, and a tap on it
// opens Settings' Online Accounts. Atoll adds no notification of its own.
//
// It does need one thing here. Atoll's session starts locked with the login keyring closed until the PIN, and
// goa-daemon's first check runs then: it finds no password, sets the flag and says "Failed to sign in" of an account
// that may be fine. Opening the keyring does not make it look again (a network change does), and while the flag stays
// true it posts nothing more, also not once the server really refuses the password. So the accounts that need attention
// are checked again, once, after the first unlock (EnsureCredentials): one that is fine loses the flag and goa-daemon
// withdraws its notification, one that is not keeps both. Measured with Debian's goa-daemon 3.58.1-2 in a container,
// with a stand-in notification server and Nextcloud; not yet on a phone (atoll-os/atoll#108).
//
// Once per start of the shell, not at each unlock: a refused password would be sent to its server every time.
// goa-daemon is D-Bus activated and is not started for this: where it does not run, it has set no flag.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const GOA = 'org.gnome.OnlineAccounts';
const GOA_PATH = '/org/gnome/OnlineAccounts';
const ACCOUNT = 'org.gnome.OnlineAccounts.Account';
// After the unlock: the PIN's check has opened the keyring by then, so this is only to keep the request out of the
// unlock's animation, and to wait for the next unlock where the screen is locked again right away
export const SETTLE_MS = 5000;

export class AccountRecheck {
    // @shield: Main.screenShield, or null where the shell has no lock screen
    constructor({shield, bus = Gio.DBus.session, settleMs = SETTLE_MS}) {
        this._shield = shield;
        this._bus = bus;
        this._settleMs = settleMs;
        this._cancellable = new Gio.Cancellable();
        this._timer = 0;
        this._signal = shield?.connect('locked-changed', () => this._follow()) ?? 0;
        this._follow();
    }

    _follow() {
        if (this._shield?.locked) {
            this._stopTimer();
            return;
        }
        this._timer ||= GLib.timeout_add(GLib.PRIORITY_DEFAULT, this._settleMs, () => {
            this._timer = 0;
            this._unfollow();
            this._recheck().catch(e => {
                if (!this._cancellable.is_cancelled())
                    console.error(`Atoll: onlineaccounts: ${e.message}`);
            });
            return GLib.SOURCE_REMOVE;
        });
    }

    async _recheck() {
        let reply;
        try {
            reply = await this._call(GOA_PATH, 'org.freedesktop.DBus.ObjectManager', 'GetManagedObjects');
        } catch (e) {
            // not running
            if (e.matches(Gio.DBusError, Gio.DBusError.SERVICE_UNKNOWN) ||
                e.matches(Gio.DBusError, Gio.DBusError.NAME_HAS_NO_OWNER))
                return;
            throw e;
        }
        const [objects] = reply.recursiveUnpack();
        const flagged = Object.keys(objects).filter(path => objects[path][ACCOUNT]?.AttentionNeeded);
        if (!flagged.length)
            return;
        // no names: an account's identity can be a mail address
        console.log(`Atoll: onlineaccounts: ${flagged.length} account(s) need attention, checked again`);
        // an account that still fails answers with an error, and goa-daemon's flag says so already
        await Promise.allSettled(flagged.map(path => this._call(path, ACCOUNT, 'EnsureCredentials')));
    }

    _call(path, iface, method) {
        return new Promise((resolve, reject) => {
            this._bus.call(GOA, path, iface, method, null, null, Gio.DBusCallFlags.NO_AUTO_START, -1,
                this._cancellable, (bus, result) => {
                    try {
                        resolve(bus.call_finish(result));
                    } catch (e) {
                        reject(e);
                    }
                });
        });
    }

    _stopTimer() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
    }

    _unfollow() {
        if (this._signal)
            this._shield.disconnect(this._signal);
        this._signal = 0;
    }

    destroy() {
        this._cancellable.cancel();
        this._stopTimer();
        this._unfollow();
    }
}
