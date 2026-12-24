# papers 51.1-2+atoll1

Debian's papers 51.1-2 and one patch. Papers is GNOME's document viewer.

| Patch | What it does |
| --- | --- |
| `0001-document-view-search-page-and-zoom-at-the-bottom.patch` | in a narrow window, a bar at the bottom with search, page number and zoom |

## Why

On a phone the zoom buttons were over the text, the page number was hidden, and the search was behind the side bar. The bar's
buttons are 48 px. In a window of more than 540 sp, so also with the phone on its side at normal text, Papers is as before.

Left as it is: the menu has 16 entries. It fits at normal text; at 150 % the keyboard shortcuts and the end of one label are
cut off on the right.

## Upstream

The patch is ours (upstream, file by hand). Drop this set, and the names in `atoll/archive/atoll-builds.pref`, once Debian's
package passes the test below.

## Test

[`atoll/patched-packages/tests/viewers-phone.sh`](../../../atoll/patched-packages/tests/viewers-phone.sh) opens a file in a headless sway with a screen of
360x780, in German, at normal and at 150 % text. The Patched packages workflow runs it on Debian's package, which has to fail,
and on the build. Not yet tested on a phone.

## Licence

As the files changed: GPL-2.0-or-later.
