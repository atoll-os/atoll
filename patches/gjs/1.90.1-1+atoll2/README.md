# gjs 1.90.1-1+atoll2

Debian's gjs 1.90.1-1 and two patches. gjs runs GNOME Shell's JavaScript.

| Patch | What it does |
| --- | --- |
| `0001-object-release-swept-gobjects-without-the-toggle-queue-lock.patch` | garbage collection frees GObjects only after it has unlocked gjs's toggle queue, so it can no longer block itself and another thread for good |
| `0002-Gio-do-not-leave-exported-interfaces-in-the-cache.patch` | a D-Bus service of a gjs program knows its own methods and properties, also when others were dropped before it |

## Why

On a OnePlus 6T the shell froze during a call (2026-12-23): no touch, no way to hang up. A core of the frozen shell
shows two threads that wait for each other:

| Thread | Holds | Waits for |
| --- | --- | --- |
| main, `ObjectInstance::update_heap_wrapper_weak_pointers()` (garbage collection) → `g_object_remove_toggle_ref()` → `g_dbus_connection_dispose()` | gjs's toggle queue (its owner field is the main thread's id) | GDBus's `message_bus_lock` |
| gdbus, `on_worker_message_received()` → `g_object_ref()` → `wrapped_gobj_toggle_notify()` → `ToggleQueue::lock()` | `message_bus_lock` | the toggle queue, spinning |

The connection being freed was GDM's private one of the unlock seconds before (the shell's `userVerifier.js` connects a
signal to it, which gives it a JS wrapper with a toggle reference). The message was a reading of the accelerometer, on
the connection shell@atoll's rotation suggestion opens for itself. Only the JS wrapper held that connection, so each message
took its reference count from one to two, which is what a toggle is, unless an earlier message was still waiting for
delivery. The shared buses have many references and never toggle this way. `rotationsuggestion.js` now holds a second reference. With Debian's gjs that makes the freeze rarer but does not rule it
out: with a second reference on each listener the test below still hung in 2 of 3 runs, after 7 to 19 seconds instead of at
once. The patch is the fix.

GSettings has the same pattern with the lock of its backend: upstream's issues
[#696](https://gitlab.gnome.org/GNOME/gjs/-/issues/696) and [#758](https://gitlab.gnome.org/GNOME/gjs/-/issues/758).
That path was not tested here.

### Services that do not know their own methods

`Gio.DBusExportedObject.wrapJSObject()` put the description of a service (`GDBusInterfaceInfo`) into GDBus's cache and never took
it out. That cache is one for the whole process, and its key is the address of the description. When garbage collection had
freed a dropped service, the entry stayed, and the next description at the same address got it, with pointers to freed memory.
Measured with Debian's gjs, 2000 services one after the other: all 1358 at an address used before were wrong, none of the 642
others. Over the bus that is "No such method" for a method that is there, or a property whose type is not valid UTF-8, which
`callpause-test.js` ran into now and then.

In GNOME Shell this needs a service that is dropped while the shell runs. `ui/accessDialog.js` makes one for each permission
dialog of the portal (the camera, for one); most others are kept for as long as the shell runs. No failure on a phone was
traced back to this, and no crash was seen in the tests, though reading freed memory can end in one. The first patch does
not change it: with it alone the test below fails as with Debian's gjs.

## Upstream

Not fixed in gjs 1.90.2 nor on its main branch (looked at on 2026-12-23).
[!1134](https://gitlab.gnome.org/GNOME/gjs/-/merge_requests/1134) splits the sweep as this patch does, and also changes the
data of the toggle notify; it was closed until it comes with a reproducer.
[!1137](https://gitlab.gnome.org/GNOME/gjs/-/merge_requests/1137), a draft, replaces the toggle queue altogether. Drop this
set, and gjs's names in `atoll/archive/atoll-builds.pref`, once Debian's gjs passes the tests below.

### Upstream (gjs, file by hand): wrapJSObject() leaves stale entries in GDBus's cache

Still in gjs 1.90.2 and on its main branch (looked at on 2026-12-25). `_wrapJSObject()` in `modules/core/overrides/Gio.js` calls
`info.cache_build()`, and nothing calls `cache_release()`. `g_dbus_interface_info_unref()` does not drop the entry, and
`g_dbus_interface_info_cache_build()` only counts up when it finds one, so an info at a reused address gets the entry of a freed
one. The call is not needed: `g_dbus_connection_register_object()` builds the cache and releases it when the export ends. The
smallest reproducer, without a bus; most of the services are wrong with 1.90.1:

```js
import Gio from 'gi://Gio';
import System from 'system';
let wrong = 0;
for (let n = 0; n < 2000; n++) {
    const info = Gio.DBusInterfaceInfo.new_for_xml(
        `<node><interface name="org.example.I${n}"><method name="M${n}"/></interface></node>`);
    Gio.DBusExportedObject.wrapJSObject(info, {});
    if (!info.lookup_method(`M${n}`))
        wrong++;
    if (n % 10 === 9)
        System.gc();
}
print(`${wrong} of 2000 wrong`);
```

## Test

[`atoll/patched-packages/tests/gjs-toggle-deadlock.sh`](../../../atoll/patched-packages/tests/gjs-toggle-deadlock.sh)
drops D-Bus connections and proxies and collects garbage while signals arrive now and then. The Patched packages workflow runs it on
Debian's gjs, which has to hang, and on the build, which has to survive. On amd64 Debian's 1.90.1-1 hung in
the first second in 12 of 12 runs, and the build survived 20 seconds (1300 collections and more) in 3 of 3.
[`gjs-interface-cache.sh`](../../../atoll/patched-packages/tests/gjs-interface-cache.sh) exports 500 services one after the other
and asks each for its method and its property, for 0002. With Debian's gjs 142 to 180 of them do not know theirs, with the build
none. Not yet tested on a phone.

## Licence

As gjs: MIT or LGPL-2.0-or-later (the files changed).
