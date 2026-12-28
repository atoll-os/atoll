# gnome-text-editor 51.0-1+atoll2

Debian's gnome-text-editor 51.0-1 and three patches.

| Patch | What it does |
| --- | --- |
| `0001-fit-a-narrow-screen.patch` | the window and the popover of recent documents fit 360 px, also with text at 150 % |
| `0002-window-header-buttons-for-a-finger.patch` | in a narrow window the buttons at the top are 44 px, not 34; they look as before |
| `0003-window-main-menu-is-a-sheet.patch` | in a small window the main menu is a sheet from the bottom, without "Keyboard Shortcuts" |

## Why

| In German | Debian's, 100 % | Debian's, 150 % |
| --- | --- | --- |
| Window | 360 | 437 |
| Open popover | 391 | 574 |

The window's width came from bars that are hidden most of the time: the one of a restored document, and Go to Line.

The main menu is a sheet from the bottom in a small window, narrow or under 400 px high, so on a phone also sideways. It is
made from the app's own menu when it opens, without the entry for the keyboard shortcuts. Wide windows keep the popover. The
style and the zoom stay in the sheet, with zoom buttons of 44 px.

The header buttons have a rule of their own and not Priel's `priel-touch`: this app does not load Priel, and 25 lines of CSS
cost less than a new dependency that GNOME would not take.

## Upstream

Upstream's main has sheets in place of the popovers, but about 3,300 changed lines, and needs GTK 4.25 and GtkSourceView
5.23. These patches are for the time until then. Drop this set, and the name in `atoll/archive/atoll-builds.pref`, once
Debian's package passes the test below.

## Test

[`atoll/patched-packages/tests/viewers-phone.sh`](../../../atoll/patched-packages/tests/viewers-phone.sh) opens a file in a
headless sway, upright (360x780), sideways (780x360) and in a wide window, in German, at normal and at 150 % text, and each
menu. The Patched packages workflow runs it on Debian's package, which has to fail, and on the build. Not yet tested on a
phone.

## Licence

As the files changed: GPL-3.0-or-later.
