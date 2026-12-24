// popup-no-keyboard.js's window: one button over all of it, whose menu a tap opens.
import Gtk from 'gi://Gtk?version=4.0';

const app = new Gtk.Application({application_id: 'test.atoll.PopupNoKeyboard'});

app.connect('activate', () => {
    const popover = new Gtk.Popover({child: new Gtk.Label({label: 'Menu'})});
    const win = new Gtk.ApplicationWindow({
        application: app, title: 'popup-no-keyboard', child: new Gtk.MenuButton({label: 'Open', popover}),
    });
    win.maximize();
    win.present();
});

app.run([]);
