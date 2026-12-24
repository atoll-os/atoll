// textselection-app.js: a text view with a selection to adjust, for textselection.sh. TEXTSELECTION_CASE is one of
//   doubletap  a text that is not editable, and nothing but GTK's own gestures
//   bubble     the app selects the word that is tapped twice
//   limit      as bubble, inside a widget with limit-events, as AdwDialog is one
//   reversed   as bubble, with the insert mark at the end of the word
// Prints
//   ready      the window is there
//   sel A B    where the selection starts and ends now
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

const which = GLib.getenv('TEXTSELECTION_CASE');
const app = new Gtk.Application({application_id: 'org.example.TextSelection', flags: Gio.ApplicationFlags.NON_UNIQUE});
app.connect('activate', () => {
    const css = new Gtk.CssProvider();
    css.load_from_string('textview { font-size: 24px; }');
    Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);

    // room above, so that the bubble has a place there
    const view = new Gtk.TextView({editable: false, top_margin: 200, vexpand: true, hexpand: true});
    const {buffer} = view;
    buffer.text = Array(12).fill('nnnn nnnn nnnn nnnn').join('\n');
    buffer.connect('mark-set', (_buffer, _iter, mark) => {
        if (mark !== buffer.get_insert() && mark !== buffer.get_selection_bound())
            return;
        const [, start, end] = buffer.get_selection_bounds();
        print(`sel ${start.get_offset()} ${end.get_offset()}`);
    });
    if (which !== 'doubletap') {
        const twice = new Gtk.GestureClick({touch_only: true, propagation_phase: Gtk.PropagationPhase.CAPTURE});
        twice.connect('pressed', (_gesture, presses, x, y) => {
            if (presses !== 2)
                return;
            const [, start] = view.get_iter_at_location(
                ...view.window_to_buffer_coords(Gtk.TextWindowType.WIDGET, x, y));
            if (!start.starts_word())
                start.backward_word_start();
            const end = start.copy();
            end.forward_word_end();
            twice.set_state(Gtk.EventSequenceState.CLAIMED);
            if (which === 'reversed')
                buffer.select_range(end, start);
            else
                buffer.select_range(start, end);
        });
        view.add_controller(twice);
    }
    const box = new Gtk.Box({limit_events: which === 'limit'});
    box.append(view);
    const window = new Gtk.ApplicationWindow({application: app, decorated: false, child: box});
    window.fullscreen();
    window.present();
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => {
        print('ready');
        return GLib.SOURCE_REMOVE;
    });
});
app.run([]);
