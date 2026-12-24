# gtk4 4.24.1+ds-1+atoll2

Debian's gtk4 4.24.1+ds-1 and seven patches.

| Patch | What it does |
| --- | --- |
| `0001-texthandle-keep-a-dragged-handle-under-the-finger.patch` | the handle of a text cursor, and of both ends of a selection, stays under the finger that drags it |
| `0002-texthandle-take-touches-in-limit-events-widgets.patch` | the handles work inside a widget with `limit-events`, such as an `AdwDialog` |
| `0003-text-keep-the-handles-in-order-of-the-text.patch` | each handle moves its own end of the selection, wherever the insert mark is |
| `0004-text-keep-the-handles-while-the-bubble-is-open.patch` | the handles stay while the bubble with Copy and Paste is open; the bubble is above the selection |
| `0005-textview-keep-a-word-selected-by-a-double-tap.patch` | a word tapped twice in a `GtkTextView` stays selected when the finger is let go |
| `0006-texthandle-go-above-the-line-without-room-below.patch` | a handle with no room below its line is above it, upside down, and can be taken there |
| `0007-text-put-the-handles-at-the-ends-of-rtl-text.patch` | in right-to-left text the handles are at the ends of the selection, not inside of it |

## Why

The handle went from character to character: it stood still while the finger moved on, and then jumped. At the edge between two
lines the cursor went back and forth. Measurements are in [#279](https://github.com/atoll-os/atoll/issues/279), with a second
change, to GDK's touch events, that is left out here.

A selection could often not be adjusted by its handles. In a dialog of libadwaita they never saw the finger, and the text below
took it. When the insert mark was at the end of the selection, each handle moved the other end. After a tap on a handle both were
gone, because the bubble it opens hid them. And a text that cannot be edited dropped a word tapped twice as soon as the finger was
let go. [#299](https://github.com/atoll-os/atoll/issues/299) has the measurements.

For a text at the lower edge of the screen, or right above the on-screen keyboard as in a chat, the handles were behind the edge
or behind the keys, and could not be taken. Now the compositor turns them over. Where the keyboard starts it only knows with
`atoll-mobile-shell` `+atoll19` or newer ([#292](https://github.com/atoll-os/atoll/pull/292)); with an older one, or another
shell, only the edge of the screen counts.

## No pin

Unlike the other sets, this one is not in `atoll/archive/atoll-builds.pref`. `+atoll2` sorts after Debian's 4.24.1+ds-1, so apt
installs it. Any newer version of Debian's replaces it, a rebuild (`+b1`) too. More than 200 packages of sid need libgtk-4-1, and
a pin would keep back those that need a newer one, and Debian's security fixes. Without it a phone at most loses the patch for a
while. The weekly security watch opens an issue when that has happened. For the same reason it is not in
`atoll/image/archive-builds.atoll`, which would fail the image then.

All packages of the source belong into the archive together: libgtk-4-dev needs libgtk-4-1 in exactly its version. The set is
built for arm64 and amd64.

## Upstream

Not filed; [#279](https://github.com/atoll-os/atoll/issues/279) is the text for the first patch, [#299](https://github.com/atoll-os/atoll/issues/299) for the others. Whether a newer GTK has it fixed was not looked
at. Drop this set once Debian's GTK passes the tests below.

## Test

[`atoll/patched-packages/tests/texthandle.sh`](../../../atoll/patched-packages/tests/texthandle.sh) drags the handle in a
headless GNOME Shell, with text from left to right and from right to left. The Patched packages workflow runs it on Debian's GTK,
where the handle has to jump, and on the build.
[`textselection.sh`](../../../atoll/patched-packages/tests/textselection.sh) adjusts a selection in four cases, one for each of
the patches 0002 to 0005, and in four more at the lower edge of the screen, in an entry and a text view, in both directions, for
0006 and 0007. All have to fail with Debian's GTK. Two more cases, with the on-screen keyboard, need our shell and are not in the
workflow: `GNOME_SHELL=/opt/gnome-mobile/bin/gnome-shell sh atoll/patched-packages/tests/textselection.sh`. `atoll/tests/builds-pin.sh` has the upgrades, `atoll/tests/security-watch.sh` the
issue. The first patch runs on a OnePlus 6T, the others were not yet tested on a phone.

## Licence

As the files changed: LGPL-2.0-or-later.
