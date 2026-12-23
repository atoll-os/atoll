// oskkeys.sh's app: a text view, or with "password" a password entry, in a window of that name
import Gtk from 'gi://Gtk?version=4.0';
import GLib from 'gi://GLib';

const [kind] = ARGV;
Gtk.init();
const field = kind === 'password' ? new Gtk.PasswordEntry()
    : new Gtk.TextView({top_margin: 12, left_margin: 12, wrap_mode: Gtk.WrapMode.WORD});
const window = new Gtk.Window({title: `oskkeys-${kind}`, child: field, default_width: 300, default_height: 300});
const loop = new GLib.MainLoop(null, false);
window.connect('close-request', () => loop.quit());
window.present();
field.grab_focus();
// what is in it, for the test
let last = null;
GLib.timeout_add(GLib.PRIORITY_DEFAULT, 20, () => {
    const text = field.text ?? field.buffer.text;
    if (text !== last)
        print(JSON.stringify(last = text));
    return GLib.SOURCE_CONTINUE;
});
loop.run();
