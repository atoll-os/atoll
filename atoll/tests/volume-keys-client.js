// volume-keys.sh's app: `gjs -m volume-keys-client.js APP_ID`. A window whose app has the action "volume-key" and prints
// "key 1" or "key -1" for it, and "active true|false" as its window gets and loses the focus. Lines on stdin: take, give
// (TakeVolumeKeys; prints "answer ok" or "answer <the error's name>"), present, quit.
import Gio from 'gi://Gio';
import GioUnix from 'gi://GioUnix';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import System from 'system';

const id = System.programArgs[0];
const app = new Gtk.Application({application_id: id});
const action = new Gio.SimpleAction({name: 'volume-key', parameter_type: new GLib.VariantType('i')});
action.connect('activate', (_a, value) => print(`key ${value.unpack()}`));
app.add_action(action);

function take(on) {
    app.get_dbus_connection().call('vibeos.Shell', '/vibeos/Shell', 'vibeos.Shell', 'TakeVolumeKeys',
        new GLib.Variant('(sb)', [id, on]), null, Gio.DBusCallFlags.NONE, -1, null, (bus, res) => {
            try {
                bus.call_finish(res);
                print('answer ok');
            } catch (e) {
                print(`answer ${Gio.DBusError.get_remote_error(e)}`);
            }
        });
}

app.connect('activate', () => {
    const win = new Gtk.ApplicationWindow({application: app, title: id});
    win.connect('notify::is-active', () => print(`active ${win.is_active}`));
    win.maximize();
    win.present();
    const input = new Gio.DataInputStream({base_stream: new GioUnix.InputStream({fd: 0})});
    const read = () => input.read_line_async(GLib.PRIORITY_DEFAULT, null, (stream, res) => {
        const [line] = stream.read_line_finish_utf8(res);
        if (line === 'take' || line === 'give')
            take(line === 'take');
        else if (line === 'present')
            win.present_with_time(GLib.MAXUINT32 >> 1);
        else {
            app.quit();
            return;
        }
        read();
    });
    read();
});
app.run([]);
