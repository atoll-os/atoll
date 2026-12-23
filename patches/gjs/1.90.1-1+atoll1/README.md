# gjs 1.90.1-1+atoll1

Debian's gjs 1.90.1-1 and one patch. gjs runs GNOME Shell's JavaScript.

| Patch | What it does |
| --- | --- |
| `0001-object-release-swept-gobjects-without-the-toggle-queue-lock.patch` | garbage collection frees GObjects only after it has unlocked gjs's toggle queue, so it can no longer block itself and another thread for good |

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

## Upstream

Not fixed in gjs 1.90.2 nor on its main branch (looked at on 2026-12-23).
[!1134](https://gitlab.gnome.org/GNOME/gjs/-/merge_requests/1134) splits the sweep as this patch does, and also changes the
data of the toggle notify; it was closed until it comes with a reproducer.
[!1137](https://gitlab.gnome.org/GNOME/gjs/-/merge_requests/1137), a draft, replaces the toggle queue altogether. Drop this
set, and gjs's names in `atoll/archive/atoll-builds.pref`, once Debian's gjs passes the test below.

## Test

[`atoll/patched-packages/tests/gjs-toggle-deadlock.sh`](../../../atoll/patched-packages/tests/gjs-toggle-deadlock.sh)
drops D-Bus connections and proxies and collects garbage while signals arrive now and then. The Patched packages workflow runs it on
Debian's gjs, which has to hang, and on the build, which has to survive. On amd64 Debian's 1.90.1-1 hung in
the first second in 12 of 12 runs, and the build survived 20 seconds (1300 collections and more) in 3 of 3. Not yet tested on a phone.

## Licence

As gjs: MIT or LGPL-2.0-or-later (the files changed).
