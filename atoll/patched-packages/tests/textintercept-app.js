// textintercept.sh's window: a button that has the focus, and a search entry that takes what is typed anywhere in the
// window (key-capture-widget). SIGUSR1 gives the button the focus back. Prints where the entry is, what its text is, and
// "ready".
import GLib from 'gi://GLib';
import GLibUnix from 'gi://GLibUnix';
import Gtk from 'gi://Gtk?version=4.0';

const app = new Gtk.Application({application_id: 'test.atoll.TextIntercept'});

app.connect('activate', () => {
    const win = new Gtk.ApplicationWindow({application: app, title: 'textintercept', decorated: false});
    const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL, spacing: 40, margin_top: 40});
    const button = new Gtk.Button({label: 'elsewhere', halign: Gtk.Align.CENTER});
    const entry = new Gtk.SearchEntry({halign: Gtk.Align.CENTER, search_delay: 0});
    entry.set_key_capture_widget(win);
    entry.connect('changed', () => print(`text ${entry.text}`));
    box.append(button);
    box.append(entry);
    win.child = box;
    win.maximize();
    win.present();
    button.grab_focus();
    GLibUnix.signal_add(GLib.PRIORITY_DEFAULT, 10, () => {
        button.grab_focus();
        return GLib.SOURCE_CONTINUE;
    });
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
        const [, rect] = entry.compute_bounds(win);
        const center = [rect.get_x() + rect.get_width() / 2, rect.get_y() + rect.get_height() / 2];
        print(`entry ${center.map(Math.round).join(' ')}`);
        print('ready');
        return GLib.SOURCE_REMOVE;
    });
});

app.run([]);
