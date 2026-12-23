// vte-touch-app.js: a terminal in a scrolled window, for vte-touch.sh. Prints a line for all that a touch brings about:
//   ready             the output is there, the cursor is in the last row
//   scrolled          the view has moved up
//   menu X Y          the context menu is open and points at X, Y
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import Vte from 'gi://Vte?version=3.91';

const later = (ms, what) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    what();
    return GLib.SOURCE_REMOVE;
});
const app = new Gtk.Application({application_id: 'org.example.VteTouch', flags: Gio.ApplicationFlags.NON_UNIQUE});
app.connect('activate', () => {
    const menu = new Gio.Menu();
    menu.append('Entry', 'app.entry');
    app.add_action(new Gio.SimpleAction({name: 'entry'}));

    const terminal = new Vte.Terminal({scroll_unit_is_pixels: true, scrollback_lines: 1000});
    terminal.set_context_menu_model(menu);
    // not in ::setup-context-menu: gjs cannot hand over its argument
    let open = null;
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
        let now = null;
        for (let child = terminal.get_first_child(); child; child = child.get_next_sibling()) {
            if (child instanceof Gtk.Popover && child.visible)
                now = child;
        }
        if (now && now !== open) {
            const [, at] = now.get_pointing_to();
            print(`menu ${at.x} ${at.y}`);
        }
        open = now;
        return GLib.SOURCE_CONTINUE;
    });
    const window = new Gtk.ApplicationWindow({
        application: app, decorated: false, child: new Gtk.ScrolledWindow({child: terminal}),
    });
    window.fullscreen();
    window.present();

    later(1000, () => {
        terminal.feed(new TextEncoder().encode(Array.from({length: 300}, (_, i) => `line ${i}\r\n`).join('')));
        later(500, () => {
            const adjustment = terminal.get_vadjustment();
            const bottom = adjustment.value;
            const id = adjustment.connect('value-changed', () => {
                if (adjustment.value < bottom - 50) {
                    adjustment.disconnect(id);
                    print('scrolled');
                }
            });
            print('ready');
        });
    });
});
app.run([]);
