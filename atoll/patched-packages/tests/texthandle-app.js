// texthandle-app.js: a text view with wide characters over the whole screen, for texthandle.sh. Prints
//   ready             the window is there
//   cursor X LINE     where the cursor is now
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

const app = new Gtk.Application({application_id: 'org.example.TextHandle', flags: Gio.ApplicationFlags.NON_UNIQUE});
app.connect('activate', () => {
    const css = new Gtk.CssProvider();
    css.load_from_string('textview { font-size: 24px; }');
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);

    const view = new Gtk.TextView();
    const letter = GLib.getenv('TEXTHANDLE_TEXT') === 'rtl' ? '\u05e9' : 'W';
    view.buffer.text = Array(12).fill(letter.repeat(12)).join('\n');
    view.buffer.place_cursor(view.buffer.get_start_iter());
    view.buffer.connect('notify::cursor-position', () => {
        const iter = view.buffer.get_iter_at_mark(view.buffer.get_insert());
        const [strong] = view.get_cursor_locations(iter);
        const [x] = view.buffer_to_window_coords(Gtk.TextWindowType.WIDGET, strong.x, strong.y);
        print(`cursor ${x} ${iter.get_line()}`);
    });
    const window = new Gtk.ApplicationWindow({application: app, decorated: false, child: view});
    window.fullscreen();
    window.present();
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => {
        print('ready');
        return GLib.SOURCE_REMOVE;
    });
});
app.run([]);
