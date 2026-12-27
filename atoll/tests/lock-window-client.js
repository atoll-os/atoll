// call-lock.sh's and ringing-lock.sh's Wayland client, a GTK app with its own process: `calls` stands in for GNOME Calls
// (owns org.gnome.Calls, has the call objects and the emergency numbers, a call window with the app id of the fork's and a
// main window with the app's), `clocks` for GNOME Clocks (owns org.gnome.clocks, a window for what rings and a main
// window), `poser` is another app whose windows take the call window's and the ringing window's app id. All open and close
// their windows as the test asks on the session bus, and count the presses and keys each window gets.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gdk from 'gi://Gdk?version=4.0';
import GdkWayland from 'gi://GdkWayland?version=4.0';
import Gtk from 'gi://Gtk?version=4.0';

const role = ARGV[0];
const CALL_ID = 'org.gnome.Calls.CallWindow';
const RINGING_ID = 'org.gnome.clocks.Ringing';
const [NAME, IDS] = {
    calls: ['org.gnome.Calls', {call: CALL_ID, main: 'org.gnome.Calls'}],
    clocks: ['org.gnome.clocks', {ringing: RINGING_ID, main: 'org.gnome.clocks'}],
    poser: ['org.atollos.Test.Poser', {call: CALL_ID, ringing: RINGING_ID}],
}[role];
// what is exported, kept from GJS's garbage collection
const exported = [];
function put(xml, object, path) {
    const wrapped = Gio.DBusExportedObject.wrapJSObject(xml, object);
    wrapped.export(bus, path);
    exported.push(wrapped);
    return wrapped;
}
GLib.set_prgname(NAME);
Gtk.init();
const bus = Gio.DBus.session;

const windows = {};
const counts = Object.fromEntries(Object.keys(IDS).map(name => [name, 0]));
counts.released = 0;          // presses that ended as a click, in any window
function show(name) {
    if (windows[name])
        return;
    const window = new Gtk.Window({title: `${role} ${name}`, default_width: 360, default_height: 780,
        decorated: false});     // no close button for the taps to hit
    window.set_child(new Gtk.Entry({valign: Gtk.Align.CENTER}));
    const count = () => {
        counts[name]++;
        return false;
    };
    const press = new Gtk.GestureClick({propagation_phase: Gtk.PropagationPhase.CAPTURE, button: 0});
    press.connect('pressed', count);
    press.connect('released', () => counts.released++);
    const key = new Gtk.EventControllerKey({propagation_phase: Gtk.PropagationPhase.CAPTURE});
    key.connect('key-pressed', count);
    window.add_controller(press);
    window.add_controller(key);
    // after GTK's own: GDK takes an id only for a window the compositor knows
    window.connect_after('map', () => window.get_surface().set_application_id(IDS[name]));
    window.maximize();
    window.present();
    windows[name] = window;
}
function hide(name) {
    windows[name]?.destroy();
    delete windows[name];
}

const CALL = 'org.gnome.Calls.Call';
const calls = new Map();
const dialed = [];
const OM = `<node><interface name="org.freedesktop.DBus.ObjectManager">
  <method name="GetManagedObjects"><arg type="a{oa{sa{sv}}}" direction="out"/></method>
  <signal name="InterfacesAdded"><arg type="o"/><arg type="a{sa{sv}}"/></signal>
  <signal name="InterfacesRemoved"><arg type="o"/><arg type="as"/></signal>
</interface></node>`;
const EMERGENCY = `<node><interface name="org.gnome.Calls.EmergencyCalls">
  <method name="GetEmergencyContacts"><arg type="a(ssia{sv})" direction="out"/></method>
  <method name="CallEmergencyContact"><arg type="s" direction="in"/></method>
</interface></node>`;
const TEST = `<node><interface name="org.atollos.Test.Client">
  <method name="Show"><arg type="s" direction="in"/></method>
  <method name="Hide"><arg type="s" direction="in"/></method>
  <method name="SetCall"><arg type="u" direction="in"/></method>
  <method name="Quit"/>
  <method name="Counts"><arg type="a{si}" direction="out"/></method>
  <method name="Dialed"><arg type="as" direction="out"/></method>
</interface></node>`;

const PATH = '/org/gnome/Calls/Call/1';
const properties = state => ({[CALL]: {State: new GLib.Variant('u', state), Inbound: new GLib.Variant('b', true)}});
const om = role === 'calls' && put(OM, {
    GetManagedObjects: () => new GLib.Variant('(a{oa{sa{sv}}})',
        [Object.fromEntries([...calls].map(([path, state]) => [path, properties(state)]))]),
}, '/org/gnome/Calls');
// STATE as in org.gnome.Calls.Call; 0 takes the call's object away
function setCall(state) {
    if (state === 0) {
        if (calls.delete(PATH))
            om.emit_signal('InterfacesRemoved', new GLib.Variant('(oas)', [PATH, [CALL]]));
    } else if (calls.has(PATH)) {
        calls.set(PATH, state);
        bus.emit_signal(null, PATH, 'org.freedesktop.DBus.Properties', 'PropertiesChanged',
            new GLib.Variant('(sa{sv}as)', [CALL, {State: new GLib.Variant('u', state)}, []]));
    } else {
        calls.set(PATH, state);
        om.emit_signal('InterfacesAdded', new GLib.Variant('(oa{sa{sv}})', [PATH, properties(state)]));
    }
}
if (role === 'calls') {
    put(EMERGENCY, {
        GetEmergencyContacts: () => [['112', 'Emergency', 0, {}]],
        CallEmergencyContact(number) {
            dialed.push(number);
            show('call');
            setCall(3);
        },
    }, '/org/gnome/Calls');
    // what a tap on Calls' icon does: its main window, with the dial pad
    put(`<node><interface name="org.freedesktop.Application">
      <method name="Activate"><arg type="a{sv}" direction="in"/></method></interface></node>`, {
        Activate: () => show('main'),
    }, '/org/gnome/Calls');
}
put(TEST, {
    Show: show,
    Hide: hide,
    SetCall: setCall,
    Quit: () => loop.quit(),
    Counts: () => counts,
    Dialed: () => dialed,
}, '/test');
const loop = new GLib.MainLoop(null, false);
Gio.bus_own_name_on_connection(bus, NAME, Gio.BusNameOwnerFlags.NONE, null, () => {
    printerr(`lock-window-client: cannot own ${NAME}`);
    loop.quit();
});
loop.run();
