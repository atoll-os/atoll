# gnome-sound-recorder 43~beta-6+atoll1

Debian's gnome-sound-recorder 43~beta-6 and three patches.

| Patch | What it does |
| --- | --- |
| `0001-window-record-at-the-bottom-of-a-phone.patch` | in a window up to 500 sp wide, "Record" is in a bar at the bottom; round buttons are 44 px; recording fits a phone on its side |
| `0002-window-one-undo-for-all-deletions.patch` | recordings deleted shortly after each other share one toast, and "Undo" brings back all |
| `0003-window-main-menu-is-a-sheet-on-a-phone.patch` | the main menu opens as Priel's sheet in a narrow window; header buttons are 44 px to touch |

## Why

"Record" was at the top, where a thumb reaches worst, while "Stop" and "Pause" are at the bottom.

Each deletion had its own toast, but "Undo" was one action for all of them. In the test below, two recordings deleted quickly are
not both back after "Undo", and one of them is in the trash. This is rule 10 of
[app-patterns.md](../../../atoll/docs/app-patterns.md). Closing the window deletes what still waits.

Priel is loaded when the app starts and is not in the package's dependencies: without `gir1.2-priel-0` the menu stays a popover.
Atoll's other apps bring it along.

## Upstream

0001 and 0002 are ours (upstream, file by hand), 0003 is for Atoll only. Drop this set once Debian's package passes the test below.

## Test

[`atoll/patched-packages/tests/viewers-phone.sh`](../../../atoll/patched-packages/tests/viewers-phone.sh) `gnome-sound-recorder`
opens three empty files in a headless sway with a screen of 360x780, in German, at normal and at 150 % text, deletes two and
presses "Undo". Where Priel is installed it looks at the menu too; the workflow has no Priel. Debian's package fails it. Recording was tried by hand with a test tone only. Not yet tested on a phone.

## Licence

LGPL-2.0-or-later, as `debian/copyright` has it for the files changed.
