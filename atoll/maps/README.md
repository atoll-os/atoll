# maps

GNOME Maps from the [atoll-os/gnome-maps](https://github.com/atoll-os/gnome-maps) fork (GPL-2.0-or-later), built for
Debian sid. The fork is upstream's `51.2` plus the commits in its `PATCHES.md`: a place or a route in a sheet
with three heights beside the map, search and buttons in reach of a thumb, room for the map on a phone on its side, and
navigation with directions (upstream's !651, with GraphHopper as the route service). With [Priel](../priel) the menus
are sheets on a narrow window. What changes and why is in the fork's `docs/atoll-mobile.md`.

`build.sh` first builds Priel's packages with `../priel/build.sh`, because Debian has none. Then it takes the fork at a
pinned commit and Debian's own `debian/` directory of the same upstream release (checked against a sha256), adds a
changelog entry, the tools for the tests, the dependencies on Priel and `-Dpriel=enabled`, builds with the fork's tests
and checks that the deb depends on `gir1.2-priel-0 (>= 0.0.9)`. Maps loads Priel when it starts, so no build tool finds
that version; it is `PRIEL` in `build.sh`. The package has
Debian's name at Debian's version plus `+atollN`. It has a library in C, so there is one package for each architecture,
and Debian's rebuilds (`+b1`) would replace it: `atoll/archive/atoll-builds.pref` pins it.

`espeak-ng` speaks the directions and is only suggested: without it Maps shows them and says nothing.

`test.sh` installs the package in a fresh container and starts it.

`+atoll2` is not yet tested on a phone.

## Build locally

```sh
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/maps/build.sh /src/out
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/maps/test.sh /src/out
```

## Release

Release Priel first (`pkg/atoll-priel/<version>`, see [its README](../priel/README.md)): the package does not install
without `gir1.2-priel-0` 0.0.9. Then the tag `pkg/atoll-maps/<version>` (`VERSION` in `build.sh`) publishes the debs,
`SHA256SUMS` and the source tarball as a GitHub release.
