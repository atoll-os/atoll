"""gnss-assist.sh's test: atoll-gnss-assist on a bus of the test's own (DBUS_SYSTEM_BUS_ADDRESS) with stand-ins for
GeoClue, NetworkManager and ModemManager in this process, and an HTTP server in place of Qualcomm's.

gnss-assist-test.py PROGRAM         the cases
gnss-assist-test.py PROGRAM run DIR PORT    the program, its files in DIR and its downloads from PORT
"""
import email.utils
import http.server
import importlib.machinery
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import threading
import time

from gi.repository import Gio, GLib

PROGRAM = sys.argv[1]
loader = importlib.machinery.SourceFileLoader("assist", PROGRAM)
assist = importlib.util.module_from_spec(importlib.util.spec_from_loader("assist", loader))
loader.exec_module(assist)

if sys.argv[2:3] == ["run"]:
    assist.LIB, port, assist.RETRY = sys.argv[3], sys.argv[4], 1
    assist.TIMESYNC, assist.CLOCK, assist.TICK = f"{assist.LIB}/synchronized", 3, 1
    real = assist.address
    assist.address = lambda server: (url := real(server)) and url.replace("https://", f"http://127.0.0.1:{port}/")
    sys.exit(assist.main())

FILE = bytes(range(256)) * 100
SERVERS = [f"http://xtrapath{n}.xtracloud.net/xtra3grc.bin" for n in (1, 2, 3)]
HERE = "47.123456"          # a position, which must not come out anywhere
XML = """<node>
<interface name="org.freedesktop.GeoClue2.Manager"><property name="InUse" type="b" access="read"/></interface>
<interface name="org.freedesktop.NetworkManager"><property name="State" type="u" access="read"/>
  <property name="Metered" type="u" access="read"/></interface>
<interface name="org.freedesktop.timedate1"><property name="NTPSynchronized" type="b" access="read"/></interface>
<interface name="org.freedesktop.DBus.ObjectManager"><method name="GetManagedObjects">
  <arg type="a{oa{sa{sv}}}" direction="out"/></method>
  <signal name="InterfacesAdded"><arg type="o"/><arg type="a{sa{sv}}"/></signal></interface>
<interface name="org.freedesktop.ModemManager1.Modem.Location"><method name="InjectAssistanceData">
  <arg type="ay" direction="in"/></method><method name="GetLocation"><arg type="a{uv}" direction="out"/></method>
</interface></node>"""
INTERFACES = {i.name: i for i in Gio.DBusNodeInfo.new_for_xml(XML).interfaces}
failures = 0


def check(name, good, detail=""):
    global failures
    failures += not good
    print(f"  {'ok' if good else 'FAIL'}: {name}{'' if good else f' ({detail})'}", flush=True)


def until(condition, seconds=8):
    end = time.monotonic() + seconds
    while not condition() and time.monotonic() < end:
        GLib.MainContext.default().iteration(False) or time.sleep(0.01)
    return condition()


class Web(http.server.BaseHTTPRequestHandler):
    asked, agents, answer = [], [], (200, FILE)
    date = None             # the file's, in seconds

    def do_GET(self):
        Web.asked.append(self.path)
        Web.agents.append(dict(self.headers))
        code, body = Web.answer
        self.send_response(code)
        if code == 302:
            self.send_header("Location", f"http://127.0.0.1:{web.server_port}/elsewhere")
        if Web.date is not None:
            self.send_header("Last-Modified", email.utils.formatdate(Web.date, usegmt=True))
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


class Bus:
    """One service on a connection of its own, so that it can come back under another owner"""
    def __init__(self, name):
        self.name = name
        self.connection = Gio.DBusConnection.new_for_address_sync(
            os.environ["DBUS_SYSTEM_BUS_ADDRESS"], Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT |
            Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, None, None)
        self.connection.call_sync("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus",
                                  "RequestName", GLib.Variant("(su)", (name, 4)), None, 0, -1, None)

    def serve(self, path, interface, methods=None, properties=None):
        return self.connection.register_object(
            path, INTERFACES[interface], methods and (lambda *a: methods(a[4], a[5], a[6])),
            properties and (lambda *a: properties(a[4])), None)

    def changed(self, path, interface, values):
        self.connection.emit_signal(None, path, "org.freedesktop.DBus.Properties", "PropertiesChanged",
                                    GLib.Variant("(sa{sv}as)", (interface, values, [])))


class World:
    synchronized = True     # as timedated says
    in_use, state, metered = True, 70, 4        # guessed: no
    capabilities = 1 | 2 | 4        # the cell, GPS twice
    modem, supported, servers, refuse = "/org/freedesktop/ModemManager1/Modem/0", 1, SERVERS, False

    def __init__(self):
        self.given, self.read = [], 0
        self.geoclue = Bus("org.freedesktop.GeoClue2")
        self.geoclue.serve(assist.GEOCLUE[1], assist.GEOCLUE[2], None, lambda _: GLib.Variant("b", self.in_use))
        self.network = Bus("org.freedesktop.NetworkManager")
        self.network.serve(assist.NETWORK[1], assist.NETWORK[2], None,
                           lambda name: GLib.Variant("u", self.state if name == "State" else self.metered))
        self.timedate = Bus("org.freedesktop.timedate1")
        self.timedate.serve(assist.TIMEDATE[1], assist.TIMEDATE[2], None, lambda _: GLib.Variant("b", self.synchronized))
        self.manager = None
        self.start_modems()

    def start_modems(self):
        if self.manager:
            self.manager.connection.close_sync()
        self.manager = Bus("org.freedesktop.ModemManager1")
        self.manager.serve(assist.MODEMS[1], assist.MODEMS[2], self.objects)
        self.manager.serve(self.modem or "/none", assist.LOCATION, self.location)

    def interfaces(self):
        return {assist.LOCATION: {"SupportedAssistanceData": GLib.Variant("u", self.supported), "AssistanceDataServers":
                GLib.Variant("as", self.servers), "Location": GLib.Variant("a{uv}", {4: GLib.Variant("s", HERE)}),
                "Capabilities": GLib.Variant("u", self.capabilities)}}

    def added(self):
        self.manager.connection.emit_signal(None, assist.MODEMS[1], assist.MODEMS[2], "InterfacesAdded",
                                            GLib.Variant("(oa{sa{sv}})", (self.modem, self.interfaces())))

    def objects(self, _method, _arguments, invocation):
        invocation.return_value(GLib.Variant("(a{oa{sa{sv}}})", ({self.modem: self.interfaces()} if self.modem else {},)))

    def location(self, method, arguments, invocation):
        if method != "InjectAssistanceData":
            self.read += 1
            return invocation.return_value(GLib.Variant("(a{uv})", ({},)))
        if self.refuse:
            return invocation.return_dbus_error("org.freedesktop.ModemManager1.Error.Core.Failed", "busy")
        self.given.append(bytes(arguments.unpack()[0]))
        invocation.return_value(None)

    def use(self, on):
        self.in_use = on
        self.geoclue.changed(assist.GEOCLUE[1], assist.GEOCLUE[2], {"InUse": GLib.Variant("b", on)})

    def net(self, state, metered):
        self.state, self.metered = state, metered
        self.network.changed(assist.NETWORK[1], assist.NETWORK[2], {"Metered": GLib.Variant("u", metered)})


class Run:
    """The program over DIR; how often it has asked the server and given data since it started"""
    all = ""

    def __init__(self, directory):
        self.out = tempfile.TemporaryFile("w+")
        self.asked, self.given = len(Web.asked), len(world.given)
        self.process = subprocess.Popen([sys.executable, __file__, PROGRAM, "run", directory, str(web.server_port)],
                                        stdout=self.out, stderr=subprocess.STDOUT)

    def text(self):
        self.out.seek(0)
        return self.out.read()

    def did(self):
        return len(Web.asked) - self.asked, len(world.given) - self.given

    def ended(self):
        return until(lambda: self.process.poll() is not None) and self.process.returncode == 0

    def says(self, words):
        return until(lambda: words in self.text())

    def stop(self):
        self.process.kill()
        self.process.wait()
        Run.all += self.text()


def aged(directory, days):
    then = time.time() - days * 86400
    os.utime(f"{directory}/xtra.bin", (then, then))


web = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Web)
threading.Thread(target=web.serve_forever, daemon=True).start()
world = World()
top = tempfile.mkdtemp(dir=os.environ["TMPDIR"])


def directory(days=None):
    d = tempfile.mkdtemp(dir=top)
    if days is not None:
        with open(f"{d}/xtra.bin", "wb") as f:
            f.write(b"old" + FILE)
        aged(d, days)
    return d


# the addresses
for server, wanted in ((SERVERS[1], "https://path2.xtracloud.net/xtra3grc.bin"),
                       ("https://path1.xtracloud.net:443/xtra2.bin", "https://path1.xtracloud.net/xtra2.bin"),
                       ("https://path1.xtracloud.net/xtra3Mgrbeji.bin", "https://path1.xtracloud.net/xtra3Mgrbeji.bin"),
                       ("http://xtrapath1.xtracloud.net.example.org/xtra3grc.bin", None),
                       ("http://example.org/xtrapath1.xtracloud.net/xtra3grc.bin", None),
                       ("http://xtrapath1.xtracloud.net/../xtra3grc.bin", None), ("file:///etc/passwd", None)):
    check(f"{server}: {wanted or 'not asked'}", assist.address(server) == wanted, assist.address(server))

# nobody uses the location, then an app does
world.in_use = False
d = directory()
r = Run(d)
r.says("waiting for an app")
world.net(70, 4)
until(lambda: False, 0.5)
check("nobody uses the location: nothing is fetched or given", r.did() == (0, 0) and r.process.poll() is None, r.did())
world.use(True)
check("an app does: fetched and given once, then it ends", r.ended() and r.did() == (1, 1), f"{r.did()} {r.text()}")
check("the modem has the file as the server sent it", world.given[-1:] == [FILE])
check("the path is one the modem names, at a server with TLS", Web.asked[-1] in
      [f"/path{n}.xtracloud.net/xtra3grc.bin" for n in (1, 2, 3)], Web.asked[-1])
check("the server hears nothing about the phone", {k.lower() for k in Web.agents[-1]} <=
      {"host", "user-agent", "accept-encoding", "connection"} and Web.agents[-1]["User-Agent"] == "xtra-client", Web.agents[-1])
r.stop()

r = Run(d)
check("again within the day: nothing to do", r.ended() and r.did() == (0, 0), f"{r.did()} {r.text()}")
r.stop()
world.start_modems()
r = Run(d)
check("ModemManager restarted: the same file again, not fetched", r.ended() and r.did() == (0, 1), f"{r.did()} {r.text()}")
r.stop()
aged(d, -3)
r = Run(d)
check("a file from the future (the clock was wrong): fetched anew", r.ended() and r.did() == (1, 1), f"{r.did()} {r.text()}")
r.stop()

# metered, offline, behind a login page
for name, state, metered in (("a metered network", 70, 1), ("one guessed metered", 70, 3), ("a login page", 60, 4), ("no network", 20, 0)):
    world.state, world.metered = state, metered
    r = Run(directory(2))
    waits = r.says("waiting for a network")
    check(f"{name}: nothing is fetched, the file of two days ago is given", waits and r.did() == (0, 1) and
          world.given[-1][:3] == b"old", f"{r.did()} {r.text()}")
    if metered == 1:
        world.net(70, 2)
        check("then one that is not: fetched and given", r.ended() and r.did() == (1, 1 + 1) and world.given[-1] == FILE,
              f"{r.did()} {r.text()}")
    r.stop()
r = Run(directory(8))
check("no network and a file of eight days: nothing is given", r.says("waiting for a network") and r.did() == (0, 0), r.did())
r.stop()
world.state, world.metered = 70, 4

# what the server may send instead
for name, answer in (("a redirect", (302, b"")), ("a page", (200, b"<html>" + FILE)), ("a scrap", (200, b"x" * 100)),
                     ("too much", (200, bytes(1 << 21))), ("an error", (503, FILE))):
    Web.answer = answer
    r = Run(directory())
    refused = r.says("again in")
    check(f"{name}: not given to the modem, every server asked once", refused and r.did() == (3, 0) and "/elsewhere" not in Web.asked,
          f"{r.did()} {r.text()}")
    if answer[0] == 503:
        for _ in range(3):
            world.net(70, 4)
        until(lambda: False, 0.4)
        check("the network's news do not hurry the next try", r.did() == (3, 0), r.did())
        Web.answer = (200, FILE)
        check("a later try works", r.ended() and r.did() == (4, 1), f"{r.did()} {r.text()}")
    r.stop()
Web.answer = (200, FILE)

# modems
world.refuse = True
r = Run(directory())
refused = r.says("did not take")
world.refuse = False
check("the modem refuses: tried again later, with a new download", refused and r.ended() and r.did() == (2, 1),
      f"{r.did()} {r.text()}")
r.stop()
world.refuse = True
r = Run(directory(0.5))
refused = r.says("did not take")
world.refuse, world.metered = False, 1
check("the modem refuses and the network is metered: the same file again", refused and r.ended() and r.did() == (0, 1) and
      world.given[-1][:3] == b"old", f"{r.did()} {r.text()}")
r.stop()
world.metered = 4
world.supported = 0
r = Run(directory())
waits = r.says("waiting for a modem whose GPS takes orbits")
until(lambda: False, 0.5)
check("ModemManager says the modem takes no XTRA: it waits", waits and r.process.poll() is None and r.did() == (0, 0),
      f"{r.did()} {r.text()}")
world.supported = 1
world.start_modems()
world.added()
check("ModemManager starts again and says it does: given", r.ended() and r.did() == (1, 1), f"{r.did()} {r.text()}")
r.stop()
world.supported, world.capabilities = 0, 1
r = Run(directory())
check("a modem without GPS: it ends", r.ended() and r.did() == (0, 0), f"{r.did()} {r.text()}")
r.stop()
world.capabilities = 1 | 2 | 4
world.supported, world.servers = 1, ["http://example.org/xtra3grc.bin"]
r = Run(directory())
check("a server that is not Qualcomm's: not asked", r.says("names no server") and r.did() == (0, 0), r.text())
r.stop()
path, world.modem, world.servers = world.modem, None, SERVERS
r = Run(directory())
waits = r.says("waiting for a modem")
world.modem = path
world.added()
check("the modem comes later", waits and r.ended() and r.did() == (1, 1), f"{r.did()} {r.text()}")
r.stop()

# the clock
world.synchronized = False
r = Run(directory())
waits = r.says("waiting for a synchronized clock")
until(lambda: False, 1.5)
held = r.did() == (1, 0)
world.synchronized = True
check("the clock is not synchronized: fetched, not given; then it is: given", waits and held and r.ended() and
      r.did() == (1, 1), f"{r.did()} {r.text()}")
r.stop()
world.synchronized = False
d = directory()
open(f"{d}/synchronized", "w").close()
r = Run(d)
check("systemd-timesyncd's file says so too", r.ended() and r.did() == (1, 1) and "clock" not in r.text(), r.text())
r.stop()
Web.date = time.time() - 3600
r, begin = Run(directory()), time.monotonic()
check("nobody synchronizes it: given after the wait", r.ended() and r.did() == (1, 1) and time.monotonic() - begin >= 3,
      f"{r.did()} {time.monotonic() - begin:.1f} s {r.text()}")
r.stop()
Web.date = time.time() + 5 * 86400
r = Run(directory())
refused = r.says("the clock is before the orbits' date; again in")
until(lambda: False, 0.5)
check("a clock before the file's date: not given", refused and r.did() == (1, 0), f"{r.did()} {r.text()}")
Web.date = time.time() - 3600
world.synchronized = True
check("then it is right: fetched anew and given", r.ended() and r.did() == (2, 1), f"{r.did()} {r.text()}")
r.stop()
Web.date = None

check("it never asks for the position, and no position comes out", world.read == 0 and HERE not in Run.all and
      "Traceback" not in Run.all, Run.all)
sys.exit(failures > 0)
