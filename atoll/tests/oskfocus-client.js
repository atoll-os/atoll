// oskfocus.js's window: a text field as a web page's is, which tells the input method where its caret is and never asks
// for the on-screen keyboard (a GtkText would, on a tap). It has the focus from the start, as a sign-in page's password
// box does, and a tap anywhere in the window leaves it the focus, as a button that takes none does. Says "client up".
import Gdk from 'gi://Gdk?version=4.0';
import Gtk from 'gi://Gtk?version=4.0';

const app = new Gtk.Application({application_id: 'test.atoll.OskFocus'});

app.connect('activate', () => {
    const win = new Gtk.ApplicationWindow({application: app, title: 'oskfocus'});
    const field = new Gtk.DrawingArea({focusable: true, hexpand: true, vexpand: true});
    const context = new Gtk.IMMulticontext();
    context.set_client_widget(field);
    const focus = new Gtk.EventControllerFocus();
    focus.connect('enter', () => {
        context.focus_in();
        context.set_cursor_location(new Gdk.Rectangle({x: 40, y: 200, width: 1, height: 24}));
    });
    focus.connect('leave', () => context.focus_out());
    field.add_controller(focus);
    win.set_child(field);
    win.maximize();
    win.present();
    field.grab_focus();
    print('client up');
});

app.run([]);
