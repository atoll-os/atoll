# console

GNOME Console from the [atoll-os/console](https://github.com/atoll-os/console) fork (GPL-3.0-or-later), built for Debian sid
on arm64 and amd64. The fork is upstream's `51.0` plus the commits in its `PATCHES.md`: on a phone the bar is at the bottom
with buttons of 48 px, a pinch changes the text size, and a long press offers "Select Text", with handles and Copy at the
thumb. The main menu is a sheet of [Priel](../priel) there. A desktop window stays as it is.

`build.sh` first builds Priel's packages with `../priel/build.sh`, because Debian has none; the fork needs Priel 0.0.8.
Then it takes the fork at a pinned commit and Debian's own `debian/` directory of the same upstream release (checked
against a sha256), adds a changelog entry and a `Recommends`, builds with `-Dpriel=enabled` and the fork's tests, under
Xvfb as Debian does, and checks that the deb depends on `libpriel-0-0`. The package has Debian's name, at Debian's version plus `+atollN`.

**VTE.** Debian's VTE claims every touch, so a finger cannot scroll, open the menu or pinch. Atoll's
([`patches/vte2.91`](../../patches/vte2.91)) leaves it alone. The package recommends that version and does not depend on it:
Console works without it, and has to install where Atoll's archive is not, as in this package's own workflow. On a phone apt's
pin brings Atoll's VTE anyway, since every image has VTE's library already.

A rebuild of Debian's (`51.0-2+b1`) would sort after `51.0-2+atoll3`. `gnome-console` is therefore in Atoll's apt pin
(`atoll/archive/atoll-builds.pref`).

The keys Esc, Tab, Ctrl, Alt and arrows are on the shell's keyboard, not here.

Not yet tested on a phone.

## Build locally

```sh
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/console/build.sh /src/out
```

## Release

Release Priel first (`pkg/atoll-priel/<version>`, see [its README](../priel/README.md)): the package does not install
without `libpriel-0-0` 0.0.8. Then the tag `pkg/atoll-console/<version>` (`VERSION` in `build.sh`)
publishes the deb, `SHA256SUMS` and the source tarball as a GitHub release.
