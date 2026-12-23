// The lock-order deadlock of gjs's toggle queue and GDBus's message_bus_lock, as gnome-shell hit it on a phone.
// argv: SECONDS PEER (the address gjs-toggle-peer.js wrote). The two sides:
//   - the listeners, private bus connections, stay alive and get a signal now and then. GDBus's worker thread takes a
//     reference to the connection of every message, with message_bus_lock held. The JS wrapper's is the only other one,
//     and from one to two is a toggle, which waits for gjs's toggle queue. The shared buses have many references and do
//     not show it, and neither does a connection with signals not delivered yet, as each holds a reference: so few
//     signals, and all of them delivered right before the garbage collection.
//   - quiet connections, with a few GDBusProxy each, are dropped and collected by System.gc(). gjs holds the toggle
//     queue while it releases them, and g_dbus_connection_dispose() waits for message_bus_lock. A thousand small
//     objects go with them: the longer the release takes, the surer a message falls into it.
// Prints a line a second and "survived" at the end; a deadlock stops it for good.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

const SECONDS = Number(ARGV[0]);
const PEER = ARGV[1];
const {AUTHENTICATION_CLIENT, MESSAGE_BUS_CONNECTION} = Gio.DBusConnectionFlags;
const open = (address, flags) => Gio.DBusConnection.new_for_address_sync(address, flags, null, null);

let heard = 0;
const listeners = Array.from({length: 10}, (_, i) => {
    const listener = open(Gio.dbus_address_get_for_bus_sync(Gio.BusType.SESSION, null),
        AUTHENTICATION_CLIENT | MESSAGE_BUS_CONNECTION);
    listener.wrapper = i;       // state on the wrapper: gjs uses a toggle reference
    listener.signal_subscribe(null, 'org.atoll.Test', 'Tick', null, null, Gio.DBusSignalFlags.NONE, () => heard++);
    return listener;
});

function garbage() {
    for (let i = 0; i < 1000; i++)
        new Gio.SimpleAction({name: 'a'}).wrapper = i;
    for (let i = 0; i < 4; i++) {
        const connection = open(PEER, AUTHENTICATION_CLIENT);
        connection.wrapper = i;
        for (let p = 0; p < 5; p++) {
            const proxy = Gio.DBusProxy.new_sync(connection, Gio.DBusProxyFlags.DO_NOT_LOAD_PROPERTIES, null, null,
                '/org/atoll/Test', 'org.atoll.Test', null);
            proxy.wrapper = p;
        }
    }
}

const context = GLib.MainContext.default();
const start = GLib.get_monotonic_time();
let rounds = 0;
for (let s = 0, second = 0; s < SECONDS; s = Math.floor((GLib.get_monotonic_time() - start) / 1e6)) {
    garbage();
    while (context.iteration(false))
        ;
    System.gc();
    rounds++;
    if (s > second) {
        second = s;
        print(`${s} s: ${rounds} rounds, ${heard} signals`);
    }
}
// with few of either the run says nothing
const enough = rounds >= 5 * SECONDS && heard >= 100 * SECONDS && listeners.every(l => !l.is_closed());
print(enough ? 'survived' : `too little happened: ${rounds} rounds, ${heard} signals`);
System.exit(enough ? 0 : 3);
