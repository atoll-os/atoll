# contacts

GNOME Contacts from the [atoll-os/gnome-contacts](https://github.com/atoll-os/gnome-contacts) fork (GPL-2.0-or-later),
built for Debian sid on arm64 and amd64. The fork is upstream's `51.0` plus the commits in its `PATCHES.md`: call, write
and send mail from a contact, sections by letter, search and "+" at the bottom edge of a narrow window, and with
[Priel](../priel) swipes, a menu on a long press, a staying section header and pull to sync. What changes and why is in
the fork's `docs/atoll-mobile.md`; how another app takes in Priel the same way, in its `docs/atoll-priel-pattern.md`.

`build.sh` first builds Priel's packages with `../priel/build.sh`, because Debian has none. Then it takes the fork at a
pinned commit and Debian's own `debian/` directory of the same upstream release (checked against a sha256), adds a
changelog entry, the build dependency `libpriel-0-dev` and `-Dpriel=enabled`, builds with the fork's tests and checks
that the deb depends on `libpriel-0-0`. The package has Debian's name at Debian's version plus `+b1+atollN`
(`+b1` is sid's rebuild).

A next rebuild of Debian's, `51.0-1+b2`, would sort after `51.0-1+b1+atoll5`. `gnome-contacts` is therefore in Atoll's apt pin
(`atoll/archive/atoll-builds.pref`), like `gnome-calls`.

The contacts role in `atoll/session/apps` names `gnome-contacts` without a version, so an image takes Debian's until
`atoll-apps` asks for this one. "Call" and "Message" show only when an app opens `tel:` and `sms:`.

It needs Priel 0.0.9, for the sheet with the letters and the buttons in the header bar. The fork's `finger-test` needs
Mutter and PipeWire and does not run in this build. Not yet tested on a phone.

## Build locally

```sh
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/contacts/build.sh /src/out
```

## Release

Release Priel first (`pkg/atoll-priel/<version>`, see [its README](../priel/README.md)): the package does not install
without `libpriel-0-0`. Then tag `pkg/atoll-contacts/<version>` (`VERSION` in `build.sh`) publishes the deb,
`SHA256SUMS` and the source tarball as a GitHub release.
