// A stand-in for GNOME Settings on the session bus, for tests that ask which page is opened: `gjs -m settings-standin.js FILE`
// adds a line "PAGE [SUBPAGE...]" to FILE for each launch-panel.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const file = Gio.File.new_for_path(ARGV[0]);
const app = new Gio.Application({application_id: 'org.gnome.Settings', flags: Gio.ApplicationFlags.IS_SERVICE});
const action = new Gio.SimpleAction({name: 'launch-panel', parameter_type: new GLib.VariantType('(sav)')});
action.connect('activate', (_action, parameter) => {
    const [page, args] = parameter.recursiveUnpack();
    const out = file.append_to(Gio.FileCreateFlags.NONE, null);
    out.write_all(`${[page, ...args].join(' ')}\n`, null);
    out.close(null);
});
app.add_action(action);
app.connect('activate', () => {});
app.hold();
app.run([]);
