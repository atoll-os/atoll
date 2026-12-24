# gnome-text-editor 51.0-1+atoll1

Debian's gnome-text-editor 51.0-1 and one patch.

| Patch | What it does |
| --- | --- |
| `0001-fit-a-narrow-screen.patch` | the window and the popover of recent documents fit 360 px, also with text at 150 % |

## Why

| In German | Debian's, 100 % | Debian's, 150 % |
| --- | --- | --- |
| Window | 360 | 437 |
| Open popover | 391 | 574 |

The window's width came from bars that are hidden most of the time: the one of a restored document, and Go to Line.

## Upstream

Upstream's main has sheets in place of the popovers, but about 3,300 changed lines, and needs GTK 4.25 and GtkSourceView 5.23.
This patch is for the time until then. Drop this set, and the name in `atoll/archive/atoll-builds.pref`, once Debian's package
passes the test below.

## Test

[`atoll/patched-packages/tests/viewers-phone.sh`](../../../atoll/patched-packages/tests/viewers-phone.sh) opens a file in a headless sway with a screen of
360x780, in German, at normal and at 150 % text. The Patched packages workflow runs it on Debian's package, which has to fail,
and on the build. Not yet tested on a phone.

## Licence

As the files changed: GPL-3.0-or-later.
