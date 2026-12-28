// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: The Atoll authors
//
// alarm-buttons.sh's apps, each a process of its own: `clocks` stands in for GNOME Clocks (an application org.gnome.clocks
// with its actions, whose notifications go out as Clocks' do, by GApplication), `other` is another application, which has
// actions of the same names and can also send a notification that says it is from Clocks.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const role = ARGV[0];
const NAME = {clocks: 'org.gnome.clocks', other: 'org.atollos.Test.Other'}[role];
const got = [];
const app = new Gio.Application({application_id: NAME, flags: Gio.ApplicationFlags.IS_SERVICE});
for (const name of ['stop-alarm', 'snooze-alarm', 'stop-timer', 'extend-timer', 'delete-alarm']) {
    const action = new Gio.SimpleAction({name, parameter_type: new GLib.VariantType('s')});
    action.connect('activate', (_a, target) => got.push(`${name} ${target.unpack()}`));
    app.add_action(action);
}
app.connect('activate', () => got.push('activate'));

const TEST = `<node><interface name="org.atollos.Test.Client">
  <method name="Ring"><arg type="s" direction="in"/><arg type="s" direction="in"/><arg type="a(ss)" direction="in"/></method>
  <method name="Pose"><arg type="s" direction="in"/><arg type="a(ss)" direction="in"/></method>
  <method name="Withdraw"><arg type="s" direction="in"/></method>
  <method name="Got"><arg type="as" direction="out"/></method>
</interface></node>`;
const test = Gio.DBusExportedObject.wrapJSObject(TEST, {
    // BUTTONS: [label, action], the action's target is ID
    Ring(id, title, buttons) {
        const notification = new Gio.Notification();
        notification.set_title(title);
        notification.set_body('Test');
        notification.set_priority(Gio.NotificationPriority.HIGH);
        buttons.forEach(([label, action]) => notification.add_button(label, `app.${action}::${id}`));
        app.send_notification(id, notification);
    },
    // the same, with the app id of Clocks
    Pose(id, buttons) {
        const v = value => new GLib.Variant('s', value);
        app.get_dbus_connection().call('org.gtk.Notifications', '/org/gtk/Notifications', 'org.gtk.Notifications',
            'AddNotification', new GLib.Variant('(ssa{sv})', ['org.gnome.clocks', id, {
                title: v('Posed'),
                priority: v('high'),
                buttons: new GLib.Variant('aa{sv}', buttons.map(([label, action]) =>
                    ({label: v(label), action: v(`app.${action}`), target: v(id)}))),
            }]), null, 0, -1, null, null);
    },
    Withdraw: id => app.withdraw_notification(id),
    // what ran since the last time
    Got: () => got.splice(0),
});
app.connect('startup', () => {
    app.hold();
    test.export(app.get_dbus_connection(), '/test');
});
app.run([]);
