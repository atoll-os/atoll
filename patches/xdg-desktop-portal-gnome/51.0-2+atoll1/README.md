# xdg-desktop-portal-gnome 51.0-2+atoll1

Debian's xdg-desktop-portal-gnome 51.0-2 and one patch. It draws the dialogs apps ask for through the portal: Open With, sharing
the screen, access to a device.

| Patch | What it does |
| --- | --- |
| `0001-dialogs-fit-a-narrow-screen.patch` | the dialogs fit a screen of 360 px, also with text at 150 % |

## Why

On 360 px the right side of these dialogs was outside the screen, with the button that goes on. Widths in German:

| Dialog | Debian's |
| --- | --- |
| Open With | 406 |
| Set Background | 432 |
| Device Access | 447 |
| Screenshot (the question whether to share it) | 540 |
| Capture Input | 541 |
| Share Screen | 664 |
| Remote Desktop | 711 |

The dialogs for access (camera, running in the background), for the name of the user and for a new launcher fit as they are.
The print dialog is GTK's own and stays 779 px wide.

In a wide window the dialogs look as before, except that a long sentence wraps where it made the dialog wider, and Capture Input
has a flat header bar.

Known limit: in German at 150 %, on the page with the options of a screenshot, the button on the right covers part of Cancel.

## Upstream

Seen in the source of 51.0; whether a newer version has it fixed was not looked at. Drop this set, and the name in
`atoll/archive/atoll-builds.pref`, once Debian's package passes the test below.

## Test

[`atoll/patched-packages/tests/portal-width.sh`](../../../atoll/patched-packages/tests/portal-width.sh) opens eight dialogs in a
headless GNOME Shell with a screen of 360x780, at normal and at 150 % text. The Patched packages workflow runs it on Debian's
package, which has to be too wide, and on the build. Not yet tested on a phone.

## Licence

As the files changed: LGPL-2.1-or-later.
