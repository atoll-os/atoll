# gnome-calculator 51.1-1+atoll2

Debian's gnome-calculator 1:51.1-1 and three patches.

| Patch | What it does |
| --- | --- |
| `0001-window-keypad-beside-the-display-when-low.patch` | in a low, wide window, as on a phone on its side, the keypad is to the right of the display |
| `0002-window-header-buttons-for-a-finger.patch` | in a narrow window the buttons at the top are 44 px, not 34, and look as before; all keys fit with text at 150 % |
| `0003-window-main-menu-is-a-sheet.patch` | in a small window the main menu is a sheet from the bottom, without "Keyboard Shortcuts" |

## Why

The window was at least 616 px high. A phone on its side has about 310 px between the shell's bars, so all keys were outside the
screen, in every mode. Upright and in a window higher than 500 px nothing changes. A new window still opens 616 px high.

The window can now be made lower than its content on a desktop: if it is also narrower than 600 px, the lowest rows are cut off.

Upright, at 150 % text, programming mode was 381 px wide on a screen of 360, and "f(x)" was cut off in every mode. The name of
financial mode in the header bar still ends in "…" at 150 %.

The main menu is a sheet from the bottom in a small window, narrow or under 400 px high, so on a phone also sideways. It is
made from the app's own menu when it opens, without the entry for the keyboard shortcuts. Wide windows keep the popover.

The header buttons have a rule of their own and not Priel's `priel-touch`: this app does not load Priel, and 25 lines of CSS
cost less than a new dependency that GNOME would not take.

## Upstream

Ours (upstream, file by hand). Drop this set once Debian's package passes the test below.

## Test

[`atoll/patched-packages/tests/viewers-phone.sh`](../../../atoll/patched-packages/tests/viewers-phone.sh) `gnome-calculator`
opens five modes in a headless sway with screens of 780x310 and 360x780, in German, at normal and at 150 % text, looks where the
keys are, and opens the menu, once also in a wide window. Debian's package fails it (616 px). Not yet tested on a phone.

## Licence

As the files changed: GPL-3.0-or-later.
