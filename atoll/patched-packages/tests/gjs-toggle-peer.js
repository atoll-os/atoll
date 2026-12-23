// The other side of gjs-toggle-deadlock.js, two processes of it. argv:
//   signals       sends org.atoll.Test.Tick on the session bus, one every 3 ms
//   server FILE   a D-Bus server, its address written to FILE: a connection to it is quiet, as the one to GDM is
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const [role, file] = ARGV;
const kept = new Set();
let server = null;
if (role === 'server') {
    server = Gio.DBusServer.new_sync('unix:tmpdir=/tmp', Gio.DBusServerFlags.NONE, Gio.dbus_generate_guid(), null, null);
    server.connect('new-connection', (_s, connection) => {
        kept.add(connection);
        connection.connect('closed', () => kept.delete(connection));
        return true;
    });
    server.start();
    GLib.file_set_contents(file, server.get_client_address());
} else {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 3, () => {
        Gio.DBus.session.emit_signal(null, '/org/atoll/Test', 'org.atoll.Test', 'Tick', null);
        return GLib.SOURCE_CONTINUE;
    });
}
new GLib.MainLoop(null, false).run();
