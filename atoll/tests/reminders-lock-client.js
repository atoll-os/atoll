// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
//
// reminders-lock.sh's other processes in one: an invented calendar in evolution-data-server, whose events begin, and
// remind, in a few seconds; and stand-ins for feedbackd and for vibeos.Wakeup, which say what they were asked for.
import ECal from 'gi://ECal?version=2.0';
import EDataServer from 'gi://EDataServer?version=1.2';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import ICalGLib from 'gi://ICalGLib?version=3.0';

const loop = GLib.MainLoop.new(null, false);
const heard = [];
let wakeup = 0, client = null;

const serve = (bus, name, path, xml, object) => {
    const exported = Gio.DBusExportedObject.wrapJSObject(xml, object);
    exported.export(bus, path);
    Gio.bus_own_name_on_connection(bus, name, Gio.BusNameOwnerFlags.NONE, null, () => {
        printerr(`no name ${name}`);
        loop.quit();
    });
    return exported;
};

function calendar() {
    const registry = EDataServer.SourceRegistry.new_sync(null);
    const source = EDataServer.Source.new_with_uid('atoll-test', null);
    source.set_display_name('Test');
    source.set_parent('local-stub');
    source.get_extension('Calendar').set_backend_name('local');
    source.get_extension('Alarms').set_include_me(true);
    registry.commit_source_sync(source, null);
    let mine;
    while (!(mine = registry.ref_source('atoll-test')))
        GLib.MainContext.default().iteration(true);
    return ECal.Client.connect_sync(mine, ECal.ClientSourceType.EVENTS, 10, null);
}

const session = Gio.DBus.session;
const feedback = serve(session, 'org.sigxcpu.Feedback', '/org/sigxcpu/Feedback', `<node><interface name="org.sigxcpu.Feedback">
  <method name="TriggerFeedback"><arg type="s" direction="in"/><arg type="s" direction="in"/><arg type="a{sv}" direction="in"/>
    <arg type="i" direction="in"/><arg type="u" direction="out"/></method>
  <method name="EndFeedback"><arg type="u" direction="in"/></method>
  <property name="Profile" type="s" access="readwrite"/></interface></node>`, {
    Profile: 'full',
    TriggerFeedback(app, event, _hints, timeout) {
        if (app === 'org.gnome.Shell.CalendarServer')
            heard.push(`${event} ${timeout}`);
        return 1;
    },
    EndFeedback() {},
});
const alarm = serve(Gio.DBus.system, 'vibeos.Wakeup', '/vibeos/Wakeup', `<node><interface name="vibeos.Wakeup">
  <method name="Set"><arg type="s" direction="in"/><arg type="x" direction="in"/><arg type="a{sv}" direction="in"/></method>
</interface></node>`, {
    Set(_key, time) {
        wakeup = time;
    },
});
const test = serve(session, 'org.atollos.Test.Calendar', '/test', `<node><interface name="org.atollos.Test.Calendar">
  <method name="Add"><arg type="s" direction="in"/></method>
  <method name="Heard"><arg type="as" direction="out"/></method>
  <method name="Wakeup"><arg type="x" direction="out"/></method></interface></node>`, {
    // an event TITLE that begins, and reminds, in three seconds
    Add(title) {
        client ??= calendar();
        const at = GLib.DateTime.new_now_utc().add_seconds(3).format('%Y%m%dT%H%M%SZ');
        client.create_object_sync(ICalGLib.Component.new_from_string(['BEGIN:VEVENT', `UID:${title}`, `DTSTAMP:${at}`,
            `SUMMARY:${title}`, `DTSTART:${at}`, 'DURATION:PT1H', 'BEGIN:VALARM', `X-EVOLUTION-ALARM-UID:${title}-alarm`,
            'ACTION:DISPLAY', `DESCRIPTION:${title}`, 'TRIGGER:PT0S', 'END:VALARM', 'END:VEVENT', ''].join('\r\n')),
        ECal.OperationFlags.NONE, null);
    },
    // what feedbackd was asked for since the last time
    Heard: () => heard.splice(0),
    Wakeup: () => wakeup,
});
void [feedback, alarm, test];
loop.run();
