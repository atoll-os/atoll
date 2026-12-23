# weather

GNOME Weather from the [atoll-os/gnome-weather](https://github.com/atoll-os/gnome-weather) fork (GPL-2.0-or-later),
built for Debian sid. The fork is upstream's `50.0` plus the commits in its `PATCHES.md`: one page to scroll with the
hours, the days, the amount of rain, wind, sunrise and sunset, places as pages to swipe and in a sheet with order and
undo, and with [Priel](../priel) a pull to refresh and a swipe to remove a place. What changes, why, and where each
value comes from is in the fork's `docs/atoll-mobile.md`.

`build.sh` first builds Priel's packages with `../priel/build.sh`, because Debian has none. Then it takes the fork at a
pinned commit and Debian's own `debian/` directory of the same upstream release (checked against a sha256), drops
Debian's one patch (the fork has it as a commit), adds a changelog entry, the dependencies on Priel and libsoup and
`-Dpriel=enabled`, builds with the fork's tests and checks that the deb depends on `gir1.2-priel-0`. The package has
Debian's name at Debian's version plus `+atollN`.

Weather is JavaScript: one package for all architectures. Debian does not rebuild such packages as `+b1`, so unlike
`gnome-calls` it needs no apt pin (`atoll/archive/atoll-builds.pref`). A new Debian revision does replace it.

The weather role in `atoll/session/apps` names `gnome-weather` without a version, so an image takes Debian's until
`atoll-apps` asks for this one.

Not yet tested on a phone. To be released with Priel 0.0.3 or later, not with 0.0.2
([priel#24](https://github.com/atoll-os/priel/issues/24)).

`test.sh` installs the package in a fresh container and starts it with one place.

## Build locally

```sh
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/weather/build.sh /src/out
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/weather/test.sh /src/out
```

## Release

Release Priel first (`pkg/atoll-priel/<version>`, see [its README](../priel/README.md)): the package does not install
without `gir1.2-priel-0`. Then tag `pkg/atoll-weather/<version>` (`VERSION` in `build.sh`) publishes the deb,
`SHA256SUMS` and the source tarball as a GitHub release.
