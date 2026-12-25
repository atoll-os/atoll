# gnome-authenticator 4.6.2-16+atoll1

Debian's gnome-authenticator 4.6.2-16 and one patch.

| Patch | What it does |
| --- | --- |
| `0001-account-add-fits-a-phone.patch` | "Add" stays on the screen with large text; "Scan QR Code" is a button in the page, not an icon in the header bar |

## Why

With text at 150 %, in German, the header bar of the form for a new account was 438 px wide on a screen of 360, and "Add" was cut
off. Scanning is the usual way to add an account, but was a 34-px icon without a name. The rest of the app fits as it is.

The patch changes only `account_add.ui`. It uses strings that the app has, so its translations stay complete.

## Not built yet

Debian's own source does not build in sid (2026-12-25): `favicon-scrapper`, a part of the app that this patch does not touch, stops
with 12 errors where a library returns `String` now, not bytes. So the set is not in `sets.list`. Once Debian's source builds again
at this version or a newer one, the line is (check version and hash):

```
gnome-authenticator 4.6.2-16 4.6.2-16+atoll1 gnome-authenticator/4.6.2-16+atoll1 a45f5b0dd19396d035d3a3214bdc446e932f1c0c1abd0963a9b09495a9b3f836 amd64
```

The patch was tried by putting the changed resource file into Debian's package.

## What the app shows when it is locked

Seen in GNOME Shell Mobile, in a container, with a passphrase set: locked, neither the window nor its card in the overview shows an
account or a code. Unlocked, the card shows the codes. Without a passphrase the app cannot be locked, and locking by itself after
some minutes is off until it is turned on.

## Upstream

Ours (upstream, file by hand). Drop this set once Debian's package passes the test below.

## Test

[`atoll/patched-packages/tests/viewers-phone.sh`](../../../atoll/patched-packages/tests/viewers-phone.sh) `gnome-authenticator`
opens the form in a headless sway with a screen of 360x780, in German, at normal and at 150 % text. It needs `gnome-keyring`.
Debian's package fails it at 150 %. Scanning needs a camera and was not tried. Not yet tested on a phone.

## Licence

As the file changed: GPL-3.
