// oskfocus.js's window: a text field as a web page's is, which tells the input method where its caret is and never asks
// for the on-screen keyboard (a GtkText would, on a tap). It has the focus from the start, as a sign-in page's password
// box does, and a tap anywhere in the window leaves it the focus, as a button that takes none does. SIGUSR1 takes the focus
// from the field, SIGUSR2 gives it back. Lines on its standard input change what has the input method's focus:
//   field        the text field
//   intercepted  no field: a GTK window that takes typed keys for a search entry elsewhere (key-capture-widget) has the
//                input method's focus as well, with the hint INHIBIT_OSK (Atoll's GTK)
//   unseen       the same with a GTK that does not say so, and an entry that cannot be seen: a caret without a height
// Says "client up".
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GLibUnix from 'gi://GLibUnix';
import GioUnix from 'gi://GioUnix';
import Gtk from 'gi://Gtk?version=4.0';

const app = new Gtk.Application({application_id: 'test.atoll.OskFocus'});

app.connect('activate', () => {
    const win = new Gtk.ApplicationWindow({application: app, title: 'oskfocus'});
    const field = new Gtk.DrawingArea({focusable: true, hexpand: true, vexpand: true});
    const context = new Gtk.IMMulticontext();
    context.set_client_widget(field);
    const focus = new Gtk.EventControllerFocus();
    const has = {
        field: [Gtk.InputHints.NONE, 24],
        intercepted: [Gtk.InputHints.INHIBIT_OSK, 24],
        unseen: [Gtk.InputHints.NONE, 0],
    };
    const focusIn = (what = 'field') => {
        const [hints, height] = has[what];
        context.input_hints = hints;
        const caret = new Gdk.Rectangle({x: 40, y: 200, width: height ? 1 : 0, height});
        // before the focus too, or that comes with the caret of the last one
        context.set_cursor_location(caret);
        context.focus_in();
        context.set_cursor_location(caret);
        // the caret goes out with the next frame, which a widget that gets the focus draws
        field.queue_draw();
        return GLib.SOURCE_CONTINUE;
    };
    focus.connect('enter', () => focusIn());
    GLibUnix.signal_add(GLib.PRIORITY_DEFAULT, 10, () => {
        context.focus_out();
        return GLib.SOURCE_CONTINUE;
    });
    GLibUnix.signal_add(GLib.PRIORITY_DEFAULT, 12, () => focusIn());
    const input = new Gio.DataInputStream({base_stream: new GioUnix.InputStream({fd: 0, close_fd: false})});
    const read = () => input.read_line_async(GLib.PRIORITY_DEFAULT, null, (_stream, result) => {
        const [line] = input.read_line_finish_utf8(result);
        if (line === null)
            return;
        focusIn(line);
        read();
    });
    read();
    focus.connect('leave', () => context.focus_out());
    field.add_controller(focus);
    win.set_child(field);
    win.maximize();
    win.present();
    field.grab_focus();
    print('client up');
});

app.run([]);
