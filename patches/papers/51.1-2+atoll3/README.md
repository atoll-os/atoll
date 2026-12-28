# papers 51.1-2+atoll3

Debian's papers 51.1-2 and three patches. Papers is GNOME's document viewer.

| Patch | What it does |
| --- | --- |
| `0001-document-view-search-page-and-zoom-at-the-bottom.patch` | in a narrow window, a bar at the bottom with search, page number and zoom |
| `0002-window-buttons-and-menu-rows-for-a-finger.patch` | in a narrow window: buttons of 44 px, rows of context menus of 44 px without the keyboard shortcuts |
| `0003-window-menus-are-sheets.patch` | in a small window the main menu and the document menu are sheets from the bottom |

## Why

On a phone the zoom buttons were over the text, the page number was hidden, and the search was behind the side bar. The bar's
buttons are 48 px. In a window of more than 540 sp, so also with the phone on its side at normal text, Papers is as before.

The buttons at the top were 34 px high, and the one to edit 40 px.

The document menu has 14 entries. As a popover it was too high for the screen, and at 150 % text the end of one label,
"Zweiseitig (ungerade Seiten links)", was cut off on the right. Now both menus are sheets from the bottom in a small window,
narrow or under 400 px high, so on a phone also sideways. They are made from Papers' own menus when they open, without the
entry for the keyboard shortcuts; long labels wrap. Wide windows keep the popovers.

The header buttons have a rule of their own and not Priel's `priel-touch`: this app does not load Priel, and 30 lines of CSS
cost less than a new dependency that GNOME would not take.

## Upstream

The patches are ours (upstream, file by hand). Drop this set, and the names in `atoll/archive/atoll-builds.pref`, once Debian's
package passes the test below.

## Test

[`atoll/patched-packages/tests/viewers-phone.sh`](../../../atoll/patched-packages/tests/viewers-phone.sh) opens a file in a
headless sway, upright (360x780), sideways (780x360) and in a wide window, in German, at normal and at 150 % text, and each
menu. The Patched packages workflow runs it on Debian's package, which has to fail, and on the build. Not yet tested on a
phone.

## Licence

As the files changed: GPL-2.0-or-later.
