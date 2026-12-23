# vte2.91 0.84.3-2+atoll1

Debian's vte2.91 0.84.3-2 and two patches. VTE is the terminal in GNOME Console and other GTK applications.

| Patch | What it does |
| --- | --- |
| `0001-widget-leave-a-touch-to-the-other-gestures.patch` | a finger scrolls the terminal, a long press opens its menu, and an application can have a pinch |
| `0002-widget-open-the-menu-of-a-long-press-at-the-finger.patch` | that menu points at the finger, not at the cursor |

## Why

VTE's click gesture (GTK 4) claimed every touch the moment it landed, and GTK then cancels all other gestures on that touch.
In GNOME Console on a phone the output could not be scrolled with a finger, and no long press opened Paste or Open Link.
VTE has the code for the long press; it was never reached. Both patches change `src/widget.cc` only.

A mouse works as before. A program that asks for the mouse (htop, vim) still gets a tap as a click.

## Upstream

Seen in the source of 0.84.3; whether a newer VTE has it fixed was not looked at. Drop this set, and VTE's names in
`atoll/archive/atoll-builds.pref`, once Debian's VTE passes the test below.

## Test

[`atoll/patched-packages/tests/vte-touch.sh`](../../../atoll/patched-packages/tests/vte-touch.sh) puts a finger on a terminal in a
headless GNOME Shell: a long press, then a drag. The Patched packages workflow runs it on Debian's VTE, which has to stay deaf,
and on the build. With the first patch alone the menu opens at the cursor, and the test fails. Not yet tested on a phone.

## Licence

As the file changed: LGPL-3.0-or-later.
