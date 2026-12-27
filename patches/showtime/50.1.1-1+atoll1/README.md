# showtime 50.1.1-1+atoll1

Debian's showtime 50.1.1-1 and two patches. Showtime is GNOME's video player.

| Patch | What it does |
| --- | --- |
| `0001-window-buttons-for-a-finger.patch` | in a narrow window the buttons at the top, and those on top of a video, are 44 px, not 34 |
| `0002-window-main-menu-is-a-sheet.patch` | in a small window the main menu is a sheet from the bottom, without "Keyboard Shortcuts" |

## Why

The menu was a popover with low rows, and shortcuts nobody can press on a phone.

The main menu is a sheet from the bottom in a small window, narrow or under 400 px high, so on a phone also sideways. It is
made from the app's own menu when it opens, without the entry for the keyboard shortcuts. Wide windows keep the popover.

The header buttons have a rule of their own and not Priel's `priel-touch`: this app does not load Priel, and 30 lines of CSS
cost less than a new dependency that GNOME would not take.

## Upstream

Ours (upstream, file by hand). Drop this set, and the name in `atoll/archive/atoll-builds.pref`, once Debian's package passes
the test below.

## Test

[`atoll/patched-packages/tests/viewers-phone.sh`](../../../atoll/patched-packages/tests/viewers-phone.sh) `showtime` opens
the window without a video in a headless sway, upright, sideways and wide, in German, at normal and at 150 % text. Debian's
package fails it. The buttons on top of a video were measured by hand, with a test picture as the video: 44 px, "Play" 56.
Not yet tested on a phone.

## Licence

As the files changed: GPL-3.0-or-later.
