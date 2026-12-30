# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
"""iio-compass.sh: what applications on the bus see of the compass. DAEMON EXPECT, with EXPECT patched or none."""
import os
import subprocess
import sys
import tempfile
import time

import dbusmock
import gi
gi.require_version('UMockdev', '1.0')
from gi.repository import Gio, GLib, UMockdev

DAEMON, EXPECT = sys.argv[1:3]
NAME, PATH, IFACE = 'net.hadess.SensorProxy', '/net/hadess/SensorProxy/Compass', 'net.hadess.SensorProxy.Compass'
fails = 0


def check(what, got, want):
    global fails
    if got == want:
        print(f'  ok: {what}: {got}')
    else:
        print(f'  FAIL: {what}: {got}, not {want}')
        fails += 1


def spin(seconds=None, until=None):
    """Runs the main loop for a time, or until something is so (10 s at most); says whether it is."""
    end = time.monotonic() + (seconds if seconds is not None else 10)
    context = GLib.MainContext.default()
    while time.monotonic() < end:
        while context.iteration(False):
            pass
        if until and until():
            return True
        time.sleep(0.01)
    return False


class App:
    """An application with a connection of its own, and what it was told."""

    def __init__(self, address):
        self.bus = Gio.DBusConnection.new_for_address_sync(
            address, Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION,
            None, None)
        self.told = []
        self.bus.signal_subscribe(NAME, 'org.freedesktop.DBus.Properties', 'PropertiesChanged', PATH, None,
                                  Gio.DBusSignalFlags.NONE, lambda *a: self.told.append(a[5].unpack()[1]))

    def call(self, method):
        self.bus.call_sync(NAME, PATH, IFACE, method, None, None, Gio.DBusCallFlags.NONE, 10000, None)

    def get(self, name):
        try:
            return self.bus.call_sync(NAME, PATH, 'org.freedesktop.DBus.Properties', 'Get',
                                      GLib.Variant('(ss)', (IFACE, name)), None, Gio.DBusCallFlags.NONE, 10000,
                                      None).unpack()[0]
        except GLib.Error:
            return None

    def readings(self):
        """What it was told of the readings; HasCompass goes to everyone."""
        return [t for t in self.told if 'CompassHeading' in t or 'CompassAccuracy' in t]


class Phone:
    """A phone with a compass of the sensor core, and the daemon under test."""

    def __init__(self, accuracy):
        self.stub = tempfile.TemporaryDirectory()
        self.measure(10, 3)
        self.testbed = UMockdev.Testbed.new()
        self.testbed.add_device('misc', 'fastrpc-sdsp', None, ['name', 'compass'],
                                ['NAME', '"compass"', 'DEVNAME', '/dev/fastrpc-sdsp',
                                 'IIO_SENSOR_PROXY_TYPE', 'ssc-compass'])
        env = dict(os.environ, UMOCKDEV_DIR=self.testbed.get_root_dir(), STUB=self.stub.name,
                   G_DEBUG='fatal-warnings')
        env['LD_PRELOAD'] = os.environ['STANDIN'] + ':' + env.get('LD_PRELOAD', '')
        env.pop('STUB_ACCURACY', None)
        if accuracy:
            env['STUB_ACCURACY'] = '1'
        self.log = open(os.path.join(self.stub.name, 'log'), 'w+')
        self.daemon = subprocess.Popen([DAEMON, '-v'], env=env, stdout=self.log, stderr=subprocess.STDOUT)
        self.address = os.environ['DBUS_SYSTEM_BUS_ADDRESS']
        first = App(self.address)
        if not spin(until=lambda: first.get('HasCompass')):
            self.end()
            sys.exit('  FAIL: the daemon found no compass')

    def measure(self, heading, accuracy):
        path = os.path.join(self.stub.name, 'compass')
        with open(path + '.new', 'w') as f:
            f.write(f'{heading} {accuracy}')
        os.rename(path + '.new', path)

    def calls(self):
        try:
            with open(os.path.join(self.stub.name, 'calls')) as f:
                return f.read().split()
        except FileNotFoundError:
            return []

    def end(self):
        check('the daemon still runs', self.daemon.poll(), None)
        self.daemon.kill()
        self.daemon.wait()
        if fails:
            self.log.seek(0)
            print(self.log.read()[-6000:])


def patched():
    print('libssc with the accuracy')
    phone = Phone(True)
    app, other = App(phone.address), App(phone.address)
    check('nobody claimed: the accuracy', app.get('CompassAccuracy'), -1)
    spin(0.3)
    check('and nothing is measured', phone.calls(), [])

    app.call('ClaimCompass')
    check('once the claim returns', (app.get('CompassHeading'), app.get('CompassAccuracy')), (10.0, 3))
    spin(until=lambda: app.readings())
    check('told', app.readings()[-1:], [{'CompassHeading': 10.0, 'CompassAccuracy': 3}])
    n = len(app.readings())
    spin(0.3)
    check('the same again is no news', len(app.readings()) - n, 0)
    phone.measure(10, 1)
    check('worse at the same heading: told', spin(until=lambda: app.readings()[-1] ==
                                                 {'CompassHeading': 10.0, 'CompassAccuracy': 1}), True)
    phone.measure(50, 1)
    check('another heading, as good: told', spin(until=lambda: app.readings()[-1] ==
                                                 {'CompassHeading': 50.0, 'CompassAccuracy': 1}), True)
    check('one that did not claim is told nothing', other.readings(), [])

    phone.measure(50, 3)
    spin(until=lambda: app.get('CompassAccuracy') == 3)
    other.call('ClaimCompass')
    check('a second one reads what is measured now', other.get('CompassAccuracy'), 3)
    app.call('ReleaseCompass')
    check('one of two released: still measured', app.get('CompassAccuracy'), 3)
    n = len(app.readings())
    other.call('ReleaseCompass')
    check('the last one released: unknown', app.get('CompassAccuracy'), -1)
    check('and stopped', phone.calls(), ['open', 'close'])
    m = len(other.readings())
    phone.measure(70, 2)
    spin(0.3)
    check('and nobody is told', (len(app.readings()) - n, len(other.readings()) - m), (0, 0))

    phone.measure(50, 3)
    app.told.clear()
    app.call('ClaimCompass')
    spin(until=lambda: app.readings())
    check('claimed again, all as before: told', app.readings()[:1], [{'CompassHeading': 50.0, 'CompassAccuracy': 3}])
    app.bus.close_sync(None)
    check('gone without a release: unknown', spin(until=lambda: other.get('CompassAccuracy') == -1), True)

    spin(until=lambda: phone.calls() == ['open', 'close'] * 2)

    # released while the sensor opens: what comes in until then is nobody's
    quick = App(phone.address)
    for method in ('ClaimCompass', 'ReleaseCompass'):
        quick.bus.call(NAME, PATH, IFACE, method, None, None, Gio.DBusCallFlags.NONE, 10000, None, None)
    spin(until=lambda: phone.calls() == ['open', 'close'] * 3)
    check('claimed and released at once: opened and closed', phone.calls()[4:], ['open', 'close'])
    check('and unknown', other.get('CompassAccuracy'), -1)
    phone.end()


def old_libssc():
    print('libssc without it')
    phone = Phone(False)
    app = App(phone.address)
    app.call('ClaimCompass')
    phone.measure(90, 2)
    check('the heading is as ever', spin(until=lambda: app.get('CompassHeading') == 90.0), True)
    check('the accuracy unknown', app.get('CompassAccuracy'), -1)
    phone.end()


def unpatched():
    phone = Phone(True)
    app = App(phone.address)
    app.call('ClaimCompass')
    check('the heading', app.get('CompassHeading'), 10.0)
    check('no accuracy without the patch', app.get('CompassAccuracy'), None)
    phone.end()


test_bus = Gio.TestDBus.new(Gio.TestDBusFlags.NONE)
test_bus.up()
os.environ['DBUS_SYSTEM_BUS_ADDRESS'] = test_bus.get_bus_address()
polkitd, polkit = dbusmock.DBusTestCase.spawn_server_template('polkitd', {}, stdout=subprocess.DEVNULL)
polkit.SetAllowed(['net.hadess.SensorProxy.claim-sensor'])
try:
    if EXPECT == 'none':
        unpatched()
    else:
        patched()
        old_libssc()
finally:
    polkitd.terminate()
    polkitd.wait()
    test_bus.down()
print('PASS' if not fails else f'FAILED: {fails}')
sys.exit(1 if fails else 0)
