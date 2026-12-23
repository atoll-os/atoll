# maps

GNOME Maps from the [atoll-os/gnome-maps](https://github.com/atoll-os/gnome-maps) fork (GPL-2.0-or-later), built for
Debian sid. The fork is upstream's `51.2` plus the commits in its `PATCHES.md`: a place or a route in a sheet beside the
map, search and buttons in reach of a thumb, and navigation with directions (upstream's !651, with GraphHopper as the
route service). What changes and why is in the fork's `docs/atoll-mobile.md`.

`build.sh` takes the fork at a pinned commit and Debian's own `debian/` directory of the same upstream release (checked
against a sha256), adds a changelog entry and the tools for the tests, and builds with the fork's tests. The package has
Debian's name at Debian's version plus `+atollN`. It has a library in C, so there is one package for each architecture,
and Debian's rebuilds (`+b1`) would replace it: `atoll/archive/atoll-builds.pref` pins it.

`espeak-ng` speaks the directions and is only suggested: without it Maps shows them and says nothing.

`test.sh` installs the package in a fresh container and starts it.

Not yet tested on a phone.

## Build locally

```sh
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/maps/build.sh /src/out
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/maps/test.sh /src/out
```

## Release

The tag `pkg/atoll-maps/<version>` (`VERSION` in `build.sh`) publishes the debs, `SHA256SUMS` and the source tarball as a
GitHub release.
