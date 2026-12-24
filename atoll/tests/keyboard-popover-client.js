// keyboard-popover.js's window: menu buttons at the top, further down and at the bottom, each with a button and a text
// field in its popover. The button has the focus at first, so the on-screen keyboard only comes up with a tap on the
// field. The window's title is about the popover opened last: "popover:TAPS:TEXT", how often its button was tapped and
// what is in its field.
import Gtk from 'gi://Gtk?version=4.0';

const app = new Gtk.Application({application_id: 'test.atoll.KeyboardPopover'});

app.connect('activate', () => {
    const win = new Gtk.ApplicationWindow({application: app, title: 'popover:', decorated: false});
    const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL});
    const button = (label, properties) => {
        const text = new Gtk.Text({width_chars: 12, margin_top: 20, margin_bottom: 20});
        const count = new Gtk.Button({label: '+', valign: Gtk.Align.CENTER});
        const child = new Gtk.Box({spacing: 12});
        child.append(count);
        child.append(text);
        const popover = new Gtk.Popover({child});
        let taps = 0;
        const tell = () => {
            win.title = `popover:${taps}:${text.text}`;
        };
        text.connect('changed', tell);
        count.connect('clicked', () => {
            taps++;
            tell();
        });
        popover.connect('map', () => {
            taps = 0;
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
