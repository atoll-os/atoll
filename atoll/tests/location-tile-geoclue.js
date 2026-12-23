// location-tile.sh's stand-in for GeoClue: the Manager the shell's agent registers with. test.GeoClue's Set makes it say
// that an app uses the location, and Agents counts the agents that came.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const MANAGER = `<node><interface name="org.freedesktop.GeoClue2.Manager">
  <property name="InUse" type="b" access="read"/>
  <property name="AvailableAccuracyLevel" type="u" access="read"/>
  <method name="AddAgent"><arg name="id" type="s" direction="in"/></method>
</interface></node>`;
const CONTROL = `<node><interface name="test.GeoClue">
  <method name="Set"><arg type="b" direction="in"/></method>
  <method name="Agents"><arg type="u" direction="out"/></method>
</interface></node>`;

let inUse = false, agents = 0;
const manager = Gio.DBusExportedObject.wrapJSObject(MANAGER, {
    get InUse() {
        return inUse;
    },
    AvailableAccuracyLevel: 8,
    AddAgent() {
        agents++;
    },
});
const control = Gio.DBusExportedObject.wrapJSObject(CONTROL, {
    Set(value) {
        inUse = value;
        manager.emit_property_changed('InUse', new GLib.Variant('b', value));
    },
    Agents: () => agents,
});
Gio.bus_own_name(Gio.BusType.SYSTEM, 'org.freedesktop.GeoClue2', Gio.BusNameOwnerFlags.NONE, bus => {
    manager.export(bus, '/org/freedesktop/GeoClue2/Manager');
    control.export(bus, '/test/GeoClue');
}, () => print('ready'), () => printerr('cannot own org.freedesktop.GeoClue2'));
new GLib.MainLoop(null, false).run();
