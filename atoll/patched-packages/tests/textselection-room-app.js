// textselection-room-app.js: a text with no room below its last line, for textselection.sh. TEXTSELECTION_CASE is one of
//   view, view-rtl          a text view of three lines at the lower edge of the window
//   entry, entry-rtl        an entry there, as a chat has it
//   keyboard, keyboard-rtl  the same entry, with GNOME Shell's on-screen keyboard
// Prints
//   ready         the window is there
//   line N X Y W  where line N is in the window now: its left end, the middle of its height, and its width
//   sel A B       where the selection starts and ends now
//   ends A B      the same as places in the window, from its left edge
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Graphene from 'gi://Graphene';
import Gtk from 'gi://Gtk?version=4.0';
import Pango from 'gi://Pango';

const [which, rtl] = GLib.getenv('TEXTSELECTION_CASE').split('-');
const LINE = rtl ? 'אאאא אאאא אאאא אאאא' : 'nnnn nnnn nnnn nnnn';
const app = new Gtk.Application({application_id: 'org.example.TextSelection', flags: Gio.ApplicationFlags.NON_UNIQUE});
app.connect('activate', () => {
    if (rtl)
        Gtk.Widget.set_default_direction(Gtk.TextDirection.RTL);
    const css = new Gtk.CssProvider();
    css.load_from_string('textview, entry { font-size: 32px; }');
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);

    let text, lines, ends;
    const say = (a, b) => print(`sel ${Math.min(a, b)} ${Math.max(a, b)}`);
    if (which === 'view') {
        text = new Gtk.TextView({left_margin: 8, right_margin: 8, bottom_margin: 14});
        const {buffer} = text;
        buffer.text = Array(3).fill(LINE).join('\n');
        buffer.connect('mark-set', () => {
            const [, start, end] = buffer.get_selection_bounds();
            say(start.get_offset(), end.get_offset());
        });
        lines = () => [0, 1, 2].map(line => {
            // the first and the last letter; what goes to the left has a negative width
            const [a, b] = [0, LINE.length - 1].map(at => text.get_iter_location(buffer.get_iter_at_line_offset(line, at)[1]));
            const ends = [a.x, a.x + a.width, b.x, b.x + b.width];
            const [x, y] = text.buffer_to_window_coords(Gtk.TextWindowType.WIDGET, Math.min(...ends), a.y);
            return [x, y + a.height / 2, Math.max(...ends) - Math.min(...ends)];
        });
        ends = () => {
            const [, ...iters] = buffer.get_selection_bounds();
            return iters.map(iter => text.buffer_to_window_coords(
                Gtk.TextWindowType.WIDGET, text.get_iter_location(iter).x, 0)[0]);
        };
    } else {
        text = new Gtk.Entry({text: LINE});
        const inner = text.get_delegate();
        const changed = () => {
            const [, start, end] = text.get_selection_bounds();
            say(start, end);
        };
        inner.connect('notify::cursor-position', changed);
        inner.connect('notify::selection-bound', changed);
        lines = () => {
            const [, bounds] = inner.compute_bounds(text);
            const {width} = inner.create_pango_layout(LINE).get_pixel_extents()[1];
            return [[bounds.get_x() + (rtl ? bounds.get_width() - width : 0),
                bounds.get_y() + bounds.get_height() / 2, width]];
        };
        ends = () => {
            const layout = inner.create_pango_layout(LINE);
            const bytes = at => new TextEncoder().encode(LINE.slice(0, at)).length;
            return text.get_selection_bounds().slice(1).map(at =>
                lines()[0][0] + layout.get_cursor_pos(bytes(at))[0].x / Pango.SCALE);
        };
    }
    const box = new Gtk.Box({orientation: Gtk.Orientation.VERTICAL});
    // something else that can have the focus, so that a tap on the text is needed
    box.append(new Gtk.Button({label: 'up here'}));
    box.append(new Gtk.Label({label: 'a message', vexpand: true}));
    box.append(text);
    // too little for a handle, but no tap on the lowest 30 px: GNOME Shell takes two of those for its keyboard
    if (which === 'entry')
        text.margin_bottom = 8;
    const window = new Gtk.ApplicationWindow({application: app, decorated: false, child: box});
    if (which === 'keyboard')
        window.maximize();
    else
        window.fullscreen();
    window.present();

    const inWindow = (x, y) => text.compute_point(window, new Graphene.Point({x, y}))[1];
    let last = '';
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
        const now = [...lines().map(([x, y, width], line) => {
            const point = inWindow(x, y);
            return `line ${line} ${Math.round(point.x)} ${Math.round(point.y)} ${Math.round(width)}`;
        }), `ends ${ends().map(x => Math.round(inWindow(x, 0).x)).join(' ')}`].join('\n');
        if (now !== last)
            print(now);
        last = now;
        return GLib.SOURCE_CONTINUE;
    });
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1200, () => {
        print('ready');
        return GLib.SOURCE_REMOVE;
    });
});
app.run([]);
