# papers 51.1-2+atoll2

Debian's papers 51.1-2 and two patches. Papers is GNOME's document viewer.

| Patch | What it does |
| --- | --- |
| `0001-document-view-search-page-and-zoom-at-the-bottom.patch` | in a narrow window, a bar at the bottom with search, page number and zoom |
| `0002-window-buttons-and-menus-for-a-finger.patch` | in a narrow window: buttons of 44 px, menu rows of 44 px without the keyboard shortcuts |

## Why

On a phone the zoom buttons were over the text, the page number was hidden, and the search was behind the side bar. The bar's
buttons are 48 px. In a window of more than 540 sp, so also with the phone on its side at normal text, Papers is as before.

The buttons at the top were 34 px high, and the one to edit 40 px.

Left as it is: the menu has 16 entries and scrolls. At 150 % text the end of one label, "Zweiseitig (ungerade Seiten links)", is
cut off on the right. The menus stay popovers: Papers does not use Priel.

## Upstream

The patches are ours (upstream, file by hand). Drop this set, and the names in `atoll/archive/atoll-builds.pref`, once Debian's
package passes the test below.

## Test

[`atoll/patched-packages/tests/viewers-phone.sh`](../../../atoll/patched-packages/tests/viewers-phone.sh) opens a file in a headless sway with a screen of
360x780, in German, at normal and at 150 % text. The Patched packages workflow runs it on Debian's package, which has to fail,
and on the build. Not yet tested on a phone.

## Licence

As the files changed: GPL-2.0-or-later.
