# loupe 51.2-1+atoll4

Debian's loupe 51.2-1 and six patches. Loupe is GNOME's image viewer.

| Patch | What it does |
| --- | --- |
| `0001-edit-crop-ellipsize-mobile-design-reset-button.patch` | upstream's commit 77110c5: the reset button of the crop page may shrink |
| `0002-edit-fit-a-narrow-screen.patch` | the crop page fits 360 px, also with text at 150 %; the reset button is an icon |
| `0003-image-view-share-and-trash-at-the-bottom.patch` | in a narrow window: share (e-mail, Open With, copy) and move to trash at the bottom |
| `0004-window-buttons-and-menu-for-a-finger.patch` | in a narrow window: buttons of 44 px, rows of context menus of 44 px without the keyboard shortcuts |
| `0005-window-main-menu-is-a-sheet.patch` | in a small window the main menu is a sheet from the bottom, without "Keyboard Shortcuts" |
| `0006-image-window-enable-editing-when-available.patch` | "Edit Image" no longer stays disabled when the picture is there before Loupe knows that it can edit it |

## Why

In German the crop page was 406 px wide, 506 at 150 % text, and Save was outside a screen of 360 px. Upstream's commit cures the
first, but leaves "Zurück…" of "Zurücksetzen", which means "Back", and at 150 % Save still covered the title.

Sharing and deleting were in the menu at the top. Undo for a deleted image is Loupe's own toast. In a window wider than Loupe's
narrow layout, so also with the phone on its side, nothing changes: there Open With and delete are in the menu, and sending by
e-mail is missing.

Loupe fades its buttons out three seconds after the last tap, and a faded widget still takes a tap: in a first build of 0003 one
tap on the empty place of the trash button deleted the picture, in a window, in fullscreen and while the buttons faded. Now the
first tap there only brings the buttons back, also if the finger stays until they are. The arrows and the zoom button, which are
upstream's, still work while they cannot be seen.

The buttons were 34 px high, and Share only 24 px wide. The main menu is a sheet from the bottom in a small window, narrow or
under 400 px high, so on a phone also sideways. It is made from the app's own menu when it opens, without the entry for the
keyboard shortcuts. Wide windows keep the popover.

Loupe asks its loaders whether it can edit a picture, and the answer can come after the picture. Nobody listened for it, so
"Edit Image" stayed disabled until the picture was zoomed or changed: seen twice in 240 starts with a loader that took three
seconds, and in each of 48 with an answer made 300 ms late. With 0006 in none of either.

The header buttons have a rule of their own and not Priel's `priel-touch`: this app does not load Priel, and 30 lines of CSS
cost less than a new dependency that GNOME would not take.

## Upstream

0001 is in upstream's main after 51.2. 0002 to 0006 are ours (upstream, file by hand). Drop this set, and the name in
`atoll/archive/atoll-builds.pref`, once Debian's package passes the test below.

## Test

[`atoll/patched-packages/tests/viewers-phone.sh`](../../../atoll/patched-packages/tests/viewers-phone.sh) opens a file in a
headless sway, upright (360x780), sideways (780x360) and in a wide window, in German, at normal and at 150 % text, and each
menu. The Patched packages workflow runs it on Debian's package, which has to fail, and on the build.
[`viewers-touch.sh`](../../../atoll/patched-packages/tests/viewers-touch.sh) puts a finger on the hidden trash button in a
headless GNOME Shell: the first tap has to leave the picture alone, the second, on the button that is back, to delete it. It
runs on the build. Not yet tested on a phone.

## Licence

As the files changed: GPL-3.0-or-later.
