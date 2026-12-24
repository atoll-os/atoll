# gnome-calculator 51.1-1+atoll1

Debian's gnome-calculator 1:51.1-1 and one patch.

| Patch | What it does |
| --- | --- |
| `0001-window-keypad-beside-the-display-when-low.patch` | in a low, wide window, as on a phone on its side, the keypad is to the right of the display |

## Why

The window was at least 616 px high. A phone on its side has about 310 px between the shell's bars, so all keys were outside the
screen, in every mode. Upright and in a window higher than 500 px nothing changes. A new window still opens 616 px high.

The window can now be made lower than its content on a desktop: if it is also narrower than 600 px, the lowest rows are cut off.

## Upstream

Ours (upstream, file by hand). Drop this set once Debian's package passes the test below.

## Test

[`atoll/patched-packages/tests/viewers-phone.sh`](../../../atoll/patched-packages/tests/viewers-phone.sh) `gnome-calculator`
opens five modes in a headless sway with a screen of 780x310, in German, at normal and at 150 % text, and looks where the digits
are. Debian's package fails it (616 px). Not yet tested on a phone.

## Licence

As the files changed: GPL-3.0-or-later.
