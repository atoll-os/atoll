#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# reminders.py SERVER CASE, run by reminders.sh on a session bus and a system bus of its own: one case of the reminders of
# GNOME Shell's calendar server SERVER, with the real evolution-data-server and an invented calendar. Stand-ins: the shell
# that shows notifications, vibeos.Wakeup, and the clock (reminders-clock.c). The clock starts on Wednesday, 10 March 2027
# at 10:00 in Berlin, whatever day it is.
import mmap
import os
import struct
import subprocess
import sys
import time

import gi

gi.require_version("ECal", "2.0")
gi.require_version("EDataServer", "1.2")
gi.require_version("ICalGLib", "3.0")
from gi.repository import ECal, EDataServer, Gio, GLib, ICalGLib  # noqa: E402

SERVER, CASE = sys.argv[1:3]
T = os.environ["ATOLL_TEST_DIR"]
NAME = "org.gnome.Shell.CalendarServer"
KEY = "org.gnome.Shell.CalendarServer"
BERLIN = GLib.TimeZone.new_identifier("Europe/Berlin")
NEW_YORK = GLib.TimeZone.new_identifier("America/New_York")
# the most a reminder may be late; EReminderWatcher's own look at the wall clock comes once a minute
SOON = 8

failed = 0
loop = GLib.MainContext.default()


def check(what, good, seen=""):
    global failed
    failed += not good
    print(f"  {'ok' if good else 'FAIL'}: {what}" + ("" if good else f" ({seen})"), flush=True)
    return good


def until(test, seconds=SOON):
    end = time.monotonic() + seconds
    while not test() and time.monotonic() < end:
        loop.iteration(False)
        time.sleep(0.01)
    return test()


def at(day, hour, minute=0, zone=BERLIN):
    return GLib.DateTime.new(zone, 2027, 3, day, hour, minute, 0).to_unix()


def clock(t):
    return GLib.DateTime.new_from_unix_utc(t).to_timezone(BERLIN).format("%a %H:%M") if t else "never"


class Clock:
    def __init__(self, start):
        path = os.path.join(T, "clock")
        with open(path, "wb") as f:
            f.write(bytes(8))
        self.path = path
        self._file = open(path, "r+b")
        self._map = mmap.mmap(self._file.fileno(), 8)
        self.sleep_until(start)

    # the phone sleeps, and the wall clock shows T as it wakes
    def sleep_until(self, t):
        self._map[:] = struct.pack("q", int(t - time.time()) + 1)

    def now(self):
        return time.time() + struct.unpack("q", self._map[:])[0]


class Shell:
    """org.gtk.Notifications: what is shown, and all that ever was"""

    XML = """<node><interface name='org.gtk.Notifications'>
      <method name='AddNotification'><arg type='s'/><arg type='s'/><arg type='a{sv}'/></method>
      <method name='RemoveNotification'><arg type='s'/><arg type='s'/></method></interface></node>"""

    def __init__(self, bus):
        self.shown, self.rang = {}, []
        node = Gio.DBusNodeInfo.new_for_xml(self.XML)
        bus.register_object("/org/gtk/Notifications", node.interfaces[0], self._call, None, None)
        Gio.bus_own_name_on_connection(bus, "org.gtk.Notifications", 0, None, None)

    def _call(self, _bus, _sender, _path, _iface, method, args, invocation):
        app, id_ = args[0], args[1]
        if method == "AddNotification":
            self.shown[id_] = args[2]
            self.rang.append((app, id_, args[2]))
        else:
            self.shown.pop(id_, None)
        invocation.return_value(None)

    def count(self, title):
        return sum(title in n["body"] for _, _, n in self.rang)

    def id_of(self, title):
        return next((i for i, n in self.shown.items() if title in n["body"]), None)


class Wakeup:
    """vibeos.Wakeup: the time each key asked for"""

    XML = """<node><interface name='vibeos.Wakeup'><method name='Set'><arg type='s'/><arg type='x'/><arg type='a{sv}'/>
      </method></interface></node>"""

    def __init__(self):
        self.bus = Gio.DBusConnection.new_for_address_sync(
            os.environ["DBUS_SYSTEM_BUS_ADDRESS"],
            Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, None, None)
        self.times = {}
        node = Gio.DBusNodeInfo.new_for_xml(self.XML)
        self.bus.register_object("/vibeos/Wakeup", node.interfaces[0], self._call, None, None)
        self.start()

    def _call(self, _bus, _sender, _path, _iface, _method, args, invocation):
        self.times[args[0]] = args[1]
        invocation.return_value(None)

    def start(self):
        self._id = Gio.bus_own_name_on_connection(self.bus, "vibeos.Wakeup", 0, None, None)

    def stop(self):
        Gio.bus_unown_name(self._id)
        self.times.clear()

    @property
    def next(self):
        return self.times.get(KEY)


class Calendar:
    def __init__(self):
        registry = EDataServer.SourceRegistry.new_sync(None)
        source = EDataServer.Source.new_with_uid("atoll-test", None)
        source.set_display_name("Test")
        source.set_parent("local-stub")
        source.get_extension("Calendar").set_backend_name("local")
        source.get_extension("Alarms").set_include_me(True)
        registry.commit_source_sync(source, None)
        until(lambda: registry.ref_source("atoll-test"))
        self.client = ECal.Client.connect_sync(
            registry.ref_source("atoll-test"), ECal.ClientSourceType.EVENTS, 10, None)

    # an event at START, "20270310T130000"; without ZONE it is at that time wherever the phone is
    def add(self, title, start, minutes=15, zone="Europe/Berlin", action="DISPLAY", rule=""):
        tz = f";TZID=/freeassociation.sourceforge.net/{zone}" if zone else ""
        uid = title.replace(" ", "-")
        self.client.create_object_sync(ICalGLib.Component.new_from_string("\r\n".join(filter(None, [
            "BEGIN:VEVENT", f"UID:{uid}", "DTSTAMP:20270301T000000Z", f"SUMMARY:{title}", f"DTSTART{tz}:{start}",
            "DURATION:PT1H", rule, "LOCATION:Room 5", "BEGIN:VALARM", f"X-EVOLUTION-ALARM-UID:{uid}-alarm",
            f"ACTION:{action}", f"DESCRIPTION:{title}", f"TRIGGER:-PT{minutes}M", "END:VALARM", "END:VEVENT", ""]))),
            ECal.OperationFlags.NONE, None)


class Server:
    def __init__(self, clock_, *args, program=SERVER):
        env = dict(os.environ, LD_PRELOAD=os.path.join(T, "clock.so"), ATOLL_TEST_CLOCK=clock_.path, CALENDAR_SERVER_DEBUG="1")
        self.log = open(os.path.join(T, "server.log"), "ab")
        self.process = subprocess.Popen([program, *args], env=env, stdin=subprocess.DEVNULL, stdout=self.log, stderr=self.log)

    # what is not shown has no button
    def act(self, action, id_):
        if not id_:
            return
        session.call_sync(NAME, "/org/gnome/Shell/CalendarServer", "org.gtk.Actions", "Activate",
                          GLib.Variant("(sava{sv})", (action, [GLib.Variant("s", id_)], {})), None, 0, -1, None)

    def stop(self):
        self.process.terminate()
        self.process.wait()


session = Gio.bus_get_sync(Gio.BusType.SESSION, None)
shell = Shell(session)
phone = Clock(at(10, 10))
calendar = Calendar()
MIDNIGHT = at(11, 0)


def asks_for(t, what, seconds=SOON):
    until(lambda: wakeup.next == t, seconds)
    return check(f"asks to be woken at {clock(t)}, {what}", wakeup.next == t, clock(wakeup.next))


def rings(title, what="", times=1):
    until(lambda: shell.count(title) >= times)
    return check(f"rings within {SOON} s of the wake-up{what}", shell.count(title) == times, f"{shell.count(title)} times")


def quiet(title, times, what, seconds=3):
    until(lambda: shell.count(title) > times, seconds)
    check(what, shell.count(title) == times, f"rang {shell.count(title)} times")


if CASE == "standby":
    wakeup = Wakeup()
    calendar.add("Dentist", "20270310T130000")
    server = Server(phone)
    asks_for(at(10, 12, 45), "a quarter of an hour before the event")
    quiet("Dentist", 0, "nothing rings before", 1)
    phone.sleep_until(at(10, 12, 45))
    if rings("Dentist"):
        n = shell.rang[-1][2]
        check("in the language of the phone, with Snooze and Dismiss", n["title"] == "Erinnerungen" and
              [b["label"] for b in n["buttons"]] == ["Schlummern", "Verwerfen"], n)
        before = phone.now()
        server.act("snooze-reminder", shell.id_of("Dentist"))
        until(lambda: not shell.shown)
        check("Snooze takes it away", not shell.shown)
        until(lambda: 0 < (wakeup.next or 0) - before < 600)
        check("and asks to be woken in 9 minutes", 535 <= (wakeup.next or 0) - before <= 545, clock(wakeup.next))
        phone.sleep_until(wakeup.next)
        rings("Dentist", " after Snooze", 2)
        server.act("dismiss-reminder", shell.id_of("Dentist"))
        until(lambda: not shell.shown)
        check("Dismiss takes it away", not shell.shown)
        asks_for(MIDNIGHT, "when it looks for the next day's reminders")
        phone.sleep_until(at(10, 14))
        quiet("Dentist", 2, "it stays away")

elif CASE == "tomorrow":
    wakeup = Wakeup()
    calendar.add("Early train", "20270311T070000", 10)
    calendar.add("Weekly", "20270304T090000", 30, rule="RRULE:FREQ=WEEKLY")
    calendar.add("Call from a Mac", "20270311T110000", 5, action="AUDIO")
    server = Server(phone)
    asks_for(MIDNIGHT, "as nothing is due today")
    phone.sleep_until(MIDNIGHT)
    asks_for(at(11, 6, 50), "for the event of the new day, asleep since the evening before")
    phone.sleep_until(at(11, 6, 50))
    rings("Early train")
    asks_for(at(11, 8, 30), "for an event that repeats every week")
    phone.sleep_until(at(11, 8, 30))
    rings("Weekly")
    asks_for(at(11, 10, 55), "for a reminder that is a sound")
    phone.sleep_until(at(11, 10, 55))
    rings("Call from a Mac")

elif CASE == "restart":
    wakeup = Wakeup()
    calendar.add("Lunch", "20270310T120000")
    calendar.add("Meeting", "20270310T140000")
    calendar.add("Tea", "20270310T160000")
    server = Server(phone)
    asks_for(at(10, 11, 45), "for the first")
    phone.sleep_until(at(10, 11, 45))
    rings("Lunch")
    server.act("snooze-reminder", shell.id_of("Lunch"))
    until(lambda: not shell.shown)
    time.sleep(1)
    server.stop()
    phone.sleep_until(at(10, 13, 50))
    server = Server(phone)
    rings("Meeting", ", due while the phone was off")
    rings("Lunch", ", snoozed before it was off", 2)
    time.sleep(1)
    server.stop()
    server = Server(phone)
    asks_for(at(10, 15, 45), "after another start")
    quiet("Meeting", 1, "what rang does not ring again")
    wakeup.stop()
    until(lambda: False, 0.5)
    wakeup.start()
    asks_for(at(10, 15, 45), "also of a vibeos.Wakeup that was restarted")

elif CASE == "alone":
    # no vibeos.Wakeup, as on a computer; and Debian's server is there first
    calendar.add("Dentist", "20270310T130000")
    other = Server(phone, program="/usr/libexec/gnome-shell-calendar-server")
    owner = lambda: session.call_sync("org.freedesktop.DBus", "/", "org.freedesktop.DBus", "NameHasOwner",  # noqa: E731
                                      GLib.Variant("(s)", (NAME,)), None, 0, -1, None)[0]
    until(owner)
    time.sleep(1)
    server = Server(phone, "--replace")
    until(lambda: other.process.poll() is not None)
    check("takes over from the server that runs already, which ends", other.process.poll() == 0 and
          server.process.poll() is None, f"{other.process.poll()}, {server.process.poll()}")
    time.sleep(2)
    phone.sleep_until(at(10, 12, 45))
    rings("Dentist", ", without vibeos.Wakeup")
    quiet("Dentist", 1, "once")

elif CASE == "app":
    # two calendar apps nobody has heard of; the events come from neither, but straight from evolution-data-server
    wakeup = Wakeup()
    apps = os.path.join(os.environ["XDG_DATA_HOME"], "applications")
    os.makedirs(apps)
    for app in "one", "two":
        with open(os.path.join(apps, f"org.example.{app}.desktop"), "w") as f:
            f.write(f"[Desktop Entry]\nType=Application\nName={app}\nExec=touch {T}/{app}\nMimeType=text/calendar;\n")
    with open(os.path.join(apps, "mimeinfo.cache"), "w") as f:
        f.write("[MIME Cache]\ntext/calendar=org.example.one.desktop;org.example.two.desktop;\n")
    calendar.add("Dentist", "20270310T130000")
    calendar.add("Lunch", "20270310T140000")
    # the one listed first is no proof: the second is chosen first
    for app, title, t in ("two", "Dentist", at(10, 12, 45)), ("one", "Lunch", at(10, 13, 45)):
        with open(os.path.join(os.environ["XDG_CONFIG_HOME"], "mimeapps.list"), "w") as f:
            f.write(f"[Default Applications]\ntext/calendar=org.example.{app}.desktop\n")
        server = Server(phone)
        asks_for(t, f"for {title}")
        phone.sleep_until(t)
        rings(title)
        server.act("open-in-app", shell.id_of(title))
        until(lambda: os.path.exists(os.path.join(T, app)))
        time.sleep(0.5)
        opened = [a for a in ("one", "two") if os.path.exists(os.path.join(T, a))]
        check(f"a tap opens the default app for text/calendar, {app}, and no other", opened == [app], opened)
        for a in opened:
            os.unlink(os.path.join(T, a))
        if app == "two":
            server.stop()

elif CASE == "zone":
    wakeup = Wakeup()
    calendar.add("Walk", "20270310T120000", 0, zone=None)
    calendar.add("Pills", "20270310T190000", 0, zone=None)
    calendar.add("Breakfast", "20270311T013000", 120, zone=None)
    calendar.add("Video call", "20270310T170000", 5)
    server = Server(phone)
    asks_for(at(10, 12), "for an event without a time zone")
    os.symlink("/usr/share/zoneinfo/America/New_York", "/etc/localtime.new")
    os.replace("/etc/localtime.new", "/etc/localtime")
    asks_for(at(10, 16, 55), "in New York, for the one with a time zone")
    phone.sleep_until(at(10, 12, 0))
    quiet("Walk", 0, "noon in Berlin passes in silence")
    phone.sleep_until(at(10, 16, 55))
    rings("Video call")
    phone.sleep_until(at(10, 12, zone=NEW_YORK))
    rings("Walk", " at noon in New York")
    asks_for(at(10, 19, zone=NEW_YORK), "at seven in New York, not in Berlin, for the one without")
    phone.sleep_until(at(10, 23, 30))
    quiet("Breakfast", 0, "the time it had in Berlin passes in silence")
    phone.sleep_until(at(10, 19, zone=NEW_YORK))
    rings("Pills")
    asks_for(at(10, 23, 30, zone=NEW_YORK), "for the one of the night")

check("the calendar server is still up", server.process.poll() is None, server.process.poll())
server.stop()
sys.exit(1 if failed else 0)
