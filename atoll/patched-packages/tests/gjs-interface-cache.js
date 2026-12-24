// Exports a D-Bus service with a method and a property of its own, asks for both over the bus, drops the service and does
// the same with the next one, as GNOME Shell does for each permission dialog of the portal (ui/accessDialog.js). Garbage is
// collected now and then. Prints how many services did not know their own method or property.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

const SERVICES = 500;
const bus = Gio.bus_get_sync(Gio.BusType.SESSION, null);
const call = (path, iface, method, args) => new Promise(resolve => {
    bus.call(bus.get_unique_name(), path, iface, method, args, null, Gio.DBusCallFlags.NONE, 5000, null, (_bus, result) => {
        try {
            resolve(bus.call_finish(result).recursiveUnpack());
        } catch (e) {
            resolve(e.message);
        }
    });
});
const loop = new GLib.MainLoop(null, false);
(async () => {
    let wrong = 0;
    for (let i = 0; i < SERVICES; i++) {
        const name = `org.example.Service${i}`, path = `/service${i}`;
        const service = Gio.DBusExportedObject.wrapJSObject(`<node><interface name="${name}">
            <method name="Method${i}"><arg type="i" direction="out"/></method>
            <property name="Property${i}" type="i" access="read"/></interface></node>`,
        {[`Method${i}`]: () => i, [`Property${i}`]: i});
        service.export(bus, path);
        const method = await call(path, name, `Method${i}`, null);
        const property = await call(path, 'org.freedesktop.DBus.Properties', 'Get',
            new GLib.Variant('(ss)', [name, `Property${i}`]));
        if ((method[0] !== i || property[0] !== i) && !wrong++)
            print(`service ${i}: ${method}, ${property}`);
        service.unexport();
        if (i % 10 === 9)
            System.gc();
    }
    print(`${wrong} of ${SERVICES} services wrong`);
})().catch(logError).finally(() => loop.quit());
loop.run();
