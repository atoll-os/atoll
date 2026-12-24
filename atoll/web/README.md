# web

GNOME Web (Epiphany) from the [atoll-os/epiphany](https://github.com/atoll-os/epiphany) fork (GPL-3.0-or-later), built
for Debian sid on arm64 and amd64. The fork is upstream's `51.3` plus the commits in its `PATCHES.md`: in a narrow
window the address and the buttons follow the finger while scrolling, a swipe on the address changes the tab, both menus
are one sheet, a long press on a link or a picture opens a sheet, text that a finger selects has handles at its ends and
a bar to copy it, the search in the page is at the bottom, a tab in the overview is closed with a swipe and can be had back, pulling a page
down reloads it, with an on-screen keyboard open the field stays in view and the bars make room, the downloads are a
sheet, and the start page has two columns. A wide window keeps its layout. What changes and why is in the fork's
`docs/atoll-mobile.md`.

`build.sh` takes the fork at a pinned commit and Debian's own `debian/` directory of the same upstream release (checked
against a sha256), adds a changelog entry and builds with the fork's tests, under Xvfb as Debian does and not as root.
Debian's own patches apply on top. The packages, `epiphany-browser` and `epiphany-browser-data`, have Debian's names and
dependencies, at Debian's version plus `+atollN`. Pulling a page down and the menus are Priel's (`../priel`, 0.0.7 or
newer), so `epiphany-browser` also needs `libpriel-0-0`; `build.sh` builds Priel first. WebKitGTK is Debian's.

A rebuild of Debian's (`51.3-1+b1`) would sort after `51.3-1+atollN`. Both packages are therefore in Atoll's apt pin
(`atoll/archive/atoll-builds.pref`). The pin also holds back a newer Epiphany of Debian's until the fork has it, so a
security fix in Epiphany needs a new build here. Those in WebKitGTK come from Debian as before.

`atoll-apps` names `epiphany-browser` without a version, and Atoll's session opens web links with it already
(`atoll/session/apps`). An image takes this one as soon as it is in Atoll's archive.

Not yet tested on a phone.

## Build locally

```sh
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/web/build.sh /src/out
```

## Release

The tag `pkg/atoll-web/<version>` (`VERSION` in `build.sh`) publishes the debs, `SHA256SUMS` and the source tarball as a
GitHub release.
