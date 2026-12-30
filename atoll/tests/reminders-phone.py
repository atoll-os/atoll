#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# Reminders to measure on a phone, in a calendar of their own on the phone. No other calendar is opened or changed.
#   reminders-phone.py add MINUTES [TITLE]   an event that begins, and reminds, in MINUTES
#   reminders-phone.py remove                the calendar "Atoll test" is gone, with all its events. Dismiss its
#                                            reminders first: what is still shown or snoozed is kept elsewhere
# Run it as the user of the session, in it or over SSH. Needs python3-gi. No test of CI's.
import os
import shutil
import sys
import time
import uuid

import gi

gi.require_version("ECal", "2.0")
gi.require_version("EDataServer", "1.2")
gi.require_version("ICalGLib", "3.0")
from gi.repository import ECal, EDataServer, GLib, ICalGLib  # noqa: E402

UID = "atoll-test-reminders"
command, minutes, title = (sys.argv[1:] + ["", "", ""])[:3]
if not (command == "remove" or command == "add" and minutes.replace(".", "", 1).isdigit()):
    sys.exit("reminders-phone.py add MINUTES [TITLE] | remove")
os.environ.setdefault("DBUS_SESSION_BUS_ADDRESS", f"unix:path=/run/user/{os.getuid()}/bus")
registry = EDataServer.SourceRegistry.new_sync(None)


def wait_for(there):
    end = time.monotonic() + 10
    while bool(registry.ref_source(UID)) != there and time.monotonic() < end:
        GLib.MainContext.default().iteration(False)
        time.sleep(0.02)
    return registry.ref_source(UID)


if command == "add":
    title = title or "Atoll test"
    if not registry.ref_source(UID):
        source = EDataServer.Source.new_with_uid(UID, None)
        source.set_display_name("Atoll test")
        source.set_parent("local-stub")
        source.get_extension("Calendar").set_backend_name("local")
        source.get_extension("Alarms").set_include_me(True)
        registry.commit_source_sync(source, None)
    client = ECal.Client.connect_sync(wait_for(True), ECal.ClientSourceType.EVENTS, 10, None)
    at = int(time.time() + float(minutes) * 60)
    start = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(at))
    client.create_object_sync(ICalGLib.Component.new_from_string("\r\n".join([
        "BEGIN:VEVENT", f"UID:{uuid.uuid4()}", f"DTSTAMP:{start}", f"SUMMARY:{title}", f"DTSTART:{start}", "DURATION:PT5M",
        "BEGIN:VALARM", "ACTION:DISPLAY", f"DESCRIPTION:{title}", "TRIGGER:PT0S", "END:VALARM", "END:VEVENT", ""])),
        ECal.OperationFlags.NONE, None)
    print(f'"{title}" reminds at {time.strftime("%H:%M:%S", time.localtime(at))}')
else:
    mine = registry.ref_source(UID)
    if mine:
        mine.remove_sync(None)
        if wait_for(False):
            sys.exit("the test calendar is still there")
    # evolution-data-server leaves the events of a calendar that is gone
    time.sleep(1)
    shutil.rmtree(os.path.join(GLib.get_user_data_dir(), "evolution", "calendar", UID), ignore_errors=True)
    print("the test calendar is gone")
