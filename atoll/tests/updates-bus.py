"""updates-bus.py system|session DIR: stand-ins on a bus of the test's own.

system: NetworkManager's Metered (the number in DIR/metered) and logind's Inhibit; what was asked for goes into
DIR/inhibit, and DIR/held is there while the inhibitor is held. ModemManager comes once DIR/call is there, with one
modem and a call in the state DIR/call names.
session: the shell's org.gtk.Notifications, each call a line in DIR/notifications, and gnome-session's Reboot. GNOME
Software comes once DIR/software is there.
"""
import os
import sys

import gi
gi.require_version("Gio", "2.0")
from gi.repository import Gio, GLib

which, where = sys.argv[1:]
MODEMS = "/org/freedesktop/ModemManager1"
CALL = f"{MODEMS}/Call/3"
XML = """<node>
<interface name="org.freedesktop.NetworkManager"><property name="Metered" type="u" access="read"/></interface>
<interface name="org.freedesktop.login1.Manager"><method name="Inhibit"><arg type="s" direction="in"/>
<arg type="s" direction="in"/><arg type="s" direction="in"/><arg type="s" direction="in"/><arg type="h" direction="out"/>
</method></interface>
<interface name="org.gtk.Notifications"><method name="AddNotification"><arg type="s" direction="in"/>
<arg type="s" direction="in"/><arg type="a{sv}" direction="in"/></method><method name="RemoveNotification">
<arg type="s" direction="in"/><arg type="s" direction="in"/></method></interface>
<interface name="org.freedesktop.DBus.ObjectManager"><method name="GetManagedObjects">
<arg type="a{oa{sa{sv}}}" direction="out"/></method></interface>
<interface name="org.freedesktop.ModemManager1.Call"><property name="State" type="i" access="read"/></interface>
<interface name="org.freedesktop.Application"><method name="ActivateAction"><arg type="s" direction="in"/>
<arg type="av" direction="in"/><arg type="a{sv}" direction="in"/></method></interface>
<interface name="org.gnome.SessionManager"><method name="Reboot"/></interface>
</node>"""


def write(name, text):
    with open(f"{where}/{name}", "a") as f:
        f.write(text + "\n")


def released(fd, _condition):
    os.close(fd)
    os.unlink(f"{where}/held")
    return False


def call(_bus, _sender, _path, _interface, method, arguments, invocation):
    given = arguments.unpack()
    if method == "Inhibit":
        ours, theirs = os.pipe()
        write("inhibit", " ".join(given))
        if given[1] == "Atoll":     # apt has one of its own for each run of dpkg
            write("held", "")
            GLib.unix_fd_add_full(0, ours, GLib.IOCondition.HUP, released)
        fds = Gio.UnixFDList.new()
        invocation.return_value_with_unix_fd_list(GLib.Variant("(h)", (fds.append(theirs),)), fds)
        os.close(theirs)
        return
    if method == "GetManagedObjects":
        voice = {"org.freedesktop.ModemManager1.Modem.Voice": {"Calls": GLib.Variant("ao", [CALL])}}
        invocation.return_value(GLib.Variant("(a{oa{sa{sv}}})", ({f"{MODEMS}/Modem/0": voice, f"{MODEMS}/Modem/1": {}},)))
        return
    if method == "AddNotification":
        body = given[2]
        buttons = ",".join(b["action"] for b in body.get("buttons", []))
        write("notifications", f"{given[0]}|{body['title']}|{body.get('body', '')}|{buttons}".replace("\n", " / "))
    elif method == "ActivateAction":
        write("notifications", f"Software {given[0]} {given[1]} {given[2]}")
    else:
        write("notifications", method)
    invocation.return_value(None)


def read(_bus, _sender, _path, _interface, name):
    with open(f"{where}/{'metered' if name == 'Metered' else 'call'}") as f:
        return GLib.Variant("u" if name == "Metered" else "i", int(f.read()))


def modem_manager():
    if not os.path.exists(f"{where}/call"):
        return True
    bus.register_object(MODEMS, node.lookup_interface("org.freedesktop.DBus.ObjectManager"), call, None, None)
    bus.register_object(CALL, node.lookup_interface("org.freedesktop.ModemManager1.Call"), None, read, None)
    Gio.bus_own_name_on_connection(bus, "org.freedesktop.ModemManager1", Gio.BusNameOwnerFlags.NONE,
                                   lambda *_: write("modem", ""), None)
    return False


def software():
    if not os.path.exists(f"{where}/software"):
        return True
    bus.register_object("/org/gnome/Software", node.lookup_interface("org.freedesktop.Application"), call, None, None)
    Gio.bus_own_name_on_connection(bus, "org.gnome.Software", Gio.BusNameOwnerFlags.NONE,
                                   lambda *_: write("software", "ready"), None)
    return False


node = Gio.DBusNodeInfo.new_for_xml(XML)
bus = Gio.bus_get_sync(Gio.BusType.SYSTEM if which == "system" else Gio.BusType.SESSION)
names = {"system": [("org.freedesktop.NetworkManager", "/org/freedesktop/NetworkManager",
                     "org.freedesktop.NetworkManager"),
                    ("org.freedesktop.login1", "/org/freedesktop/login1", "org.freedesktop.login1.Manager")],
         "session": [("org.gtk.Notifications", "/org/gtk/Notifications", "org.gtk.Notifications"),
                     ("org.gnome.SessionManager", "/org/gnome/SessionManager", "org.gnome.SessionManager")]}
for name, path, interface in names[which]:
    bus.register_object(path, node.lookup_interface(interface), call, read, None)
    Gio.bus_own_name_on_connection(bus, name, Gio.BusNameOwnerFlags.NONE, None, None)
if which == "system":
    GLib.timeout_add(100, modem_manager)
else:
    GLib.timeout_add(100, software)
GLib.timeout_add(100, lambda: write("ready", ""))
GLib.MainLoop().run()
