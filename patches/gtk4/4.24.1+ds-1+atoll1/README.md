# gtk4 4.24.1+ds-1+atoll1

Debian's gtk4 4.24.1+ds-1 and one patch.

| Patch | What it does |
| --- | --- |
| `0001-texthandle-keep-a-dragged-handle-under-the-finger.patch` | the handle of a text cursor, and of both ends of a selection, stays under the finger that drags it |

## Why

The handle went from character to character: it stood still while the finger moved on, and then jumped. At the edge between two
lines the cursor went back and forth. Measurements are in [#279](https://github.com/atoll-os/atoll/issues/279), with a second
change, to GDK's touch events, that is left out here.

## No pin

Unlike the other sets, this one is not in `atoll/archive/atoll-builds.pref`. `+atoll1` sorts after Debian's 4.24.1+ds-1, so apt
installs it. Any newer version of Debian's replaces it, a rebuild (`+b1`) too. More than 200 packages of sid need libgtk-4-1, and
a pin would keep back those that need a newer one, and Debian's security fixes. Without it a phone at most loses the patch for a
while. The weekly security watch opens an issue when that has happened. For the same reason it is not in
`atoll/image/archive-builds.atoll`, which would fail the image then.

All packages of the source belong into the archive together: libgtk-4-dev needs libgtk-4-1 in exactly its version. The set is
built for arm64 and amd64.

## Upstream

Not filed; [#279](https://github.com/atoll-os/atoll/issues/279) is the text for it. Whether a newer GTK has it fixed was not looked
at. Drop this set once Debian's GTK passes the test below.

## Test

[`atoll/patched-packages/tests/texthandle.sh`](../../../atoll/patched-packages/tests/texthandle.sh) drags the handle in a
headless GNOME Shell, with text from left to right and from right to left. The Patched packages workflow runs it on Debian's GTK,
where the handle has to jump, and on the build. `atoll/tests/builds-pin.sh` has the upgrades, `atoll/tests/security-watch.sh` the
issue. Not yet tested on a phone.

## Licence

As the files changed: LGPL-2.0-or-later.
