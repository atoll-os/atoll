# calendar

GNOME Calendar from the [atoll-os/gnome-calendar](https://github.com/atoll-os/gnome-calendar) fork (GPL-3.0-or-later),
built for Debian sid on arm64 and amd64. The fork is upstream's `51.0` plus the commits in its `PATCHES.md`: in a narrow
window a month with a dot per calendar above the list of events, swipes between months or weeks, a page for an event,
sheets for dates and times (the time with the picker of [Priel](../priel)), and "Today" and "New Event" at the bottom
edge. A wide window looks as it did; there too, the end of an event moves along with its start. What changes and why is
in the fork's `docs/atoll-mobile.md`.

`build.sh` first builds Priel's packages with `../priel/build.sh`, because Debian has none; the fork needs Priel 0.0.7.
Then it takes the fork at a pinned commit and Debian's own `debian/` directory of the same upstream release (checked
against a sha256), adds a changelog entry, builds with `-Dpriel=enabled` and the fork's tests, under Xvfb as Debian
does, and checks that the deb depends on `libpriel-0-0`. The package has Debian's name, at Debian's version plus
`+atollN`.

A next rebuild of Debian's, `51.0-1+b2`, would sort after `51.0-1+b1+atoll4`. `gnome-calendar` is therefore in Atoll's apt pin
(`atoll/archive/atoll-builds.pref`), like `gnome-calls`.

`atoll-apps` names `gnome-calendar` without a version, so an image takes this one as soon as it is in Atoll's archive.

Not yet tested on a phone.

## Build locally

```sh
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/calendar/build.sh /src/out
```

## Release

Release Priel first (`pkg/atoll-priel/<version>`, see [its README](../priel/README.md)): the package does not install
without `libpriel-0-0` 0.0.7. Then the tag `pkg/atoll-calendar/<version>` (`VERSION` in `build.sh`) publishes the deb,
`SHA256SUMS` and the source tarball as a GitHub release.
