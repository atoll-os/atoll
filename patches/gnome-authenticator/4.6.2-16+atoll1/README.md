# gnome-authenticator 4.6.2-16+atoll1

Debian's gnome-authenticator 4.6.2-16 and one patch.

| Patch | What it does |
| --- | --- |
| `0001-account-add-fits-a-phone.patch` | "Add" stays on the screen with large text; "Scan QR Code" is a button in the page, not an icon in the header bar |

## Why

With text at 150 %, in German, the header bar of the form for a new account was 438 px wide on a screen of 360, and "Add" was cut
off. Scanning is the usual way to add an account, but was a 34-px icon without a name. The rest of the app fits as it is.

The patch changes only `account_add.ui`. It uses strings that the app has, so its translations stay complete.

## Upstream

Ours (upstream, file by hand). Drop this set once Debian's package passes the test below.

## Test

[`atoll/patched-packages/tests/viewers-phone.sh`](../../../atoll/patched-packages/tests/viewers-phone.sh) `gnome-authenticator`
opens the form in a headless sway with a screen of 360x780, in German, at normal and at 150 % text. It needs `gnome-keyring`.
Debian's package fails it at 150 %. The patch was tried by putting the changed resource file into Debian's package; the package
itself was not built. Scanning needs a camera and was not tried. Not yet tested on a phone.

## Licence

As the file changed: GPL-3.
