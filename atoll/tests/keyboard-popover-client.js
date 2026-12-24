// keyboard-popover.js's window: menu buttons at the top, further down and at the bottom, each with a text field in its
// popover. The window's title says what is in the field of the one opened last: "popover:TEXT".
import Gtk from 'gi://Gtk?version=4.0';

const app = new Gtk.Application({application_id: 'test.atoll.KeyboardPopover'});

app.connect('activate', () => {
    const win = new Gtk.ApplicationWindow({application: app, title: 'popover:', decorated: false});
    const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL});
    const button = (label, properties) => {
        const text = new Gtk.Text({width_chars: 12, margin_top: 20, margin_bottom: 20});
        const popover = new Gtk.Popover({child: text});
        const tell = () => {
            win.title = `popover:${text.text}`;
        };
        text.connect('changed', tell);
        popover.connect('map', () => {
            text.text = '';
            tell();
        });
        box.append(new Gtk.MenuButton({label, popover, halign: Gtk.Align.CENTER, ...properties}));
    };
    button('top', {margin_top: 40});
    button('middle', {margin_top: 110});
    button('bottom', {vexpand: true, valign: Gtk.Align.END, margin_bottom: 120});
    win.child = box;
    win.maximize();
    win.present();
});

app.run([]);
