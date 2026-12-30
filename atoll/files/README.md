# files

GNOME Files from the [atoll-os/nautilus](https://github.com/atoll-os/nautilus) fork (GPL-3.0-or-later), built for Debian
sid on arm64 and amd64. The fork is upstream's `51.0.1` plus the commits in its `PATCHES.md`: in a narrow window a tap
opens, a long press selects and dragging on selects a range, a bar at the bottom has Share, Copy, Move and Trash, the
list shows names again, and the dialog about a file that exists fits the screen. The file chooser, which other apps open
through the portal, can be used with one hand. Swiping from the edge goes back, recent files are in the bottom bar,
renaming opens a sheet, and so do the menus, with [Priel](../priel). A wide window stays as it is. What changes and why is in the fork's `docs/atoll-mobile.md`.

`build.sh` first builds Priel's packages with `../priel/build.sh`, because Debian has none; the fork needs Priel 0.0.9 or
later, and the package asks for at least the version it was built with. Then it takes the fork at a pinned commit and Debian's own `debian/` directory of the same upstream release (checked
against a sha256), adds a changelog entry and builds with the fork's tests, as Debian does. Debian's one patch switches
off the test of the file chooser; another patch stops the build, to be looked at. The subproject `libgxdp` comes from
Debian's upstream tarball (sha256 too). The packages have Debian's names and dependencies, at Debian's version plus
`+atollN`. One differs: `gnome-sushi` is suggested, not recommended. It previews a file with the space bar of a keyboard,
and since 51 it needs LibreOffice.

Without Priel the fork still builds, with popovers for menus. `build.sh` therefore passes `-Dpriel=enabled`, and checks that
the package depends on `libpriel-0-0` and that `nautilus` is linked to it.

No other test is switched off. Two that failed now and then with the unpatched 51.0.1 too are fixed in the fork: a crash
when a view closes early (`test-files-view`) and a race in `test-bookmarks`. If a test fails, the build prints what it
wrote (`atoll/tools/failed-tests.py`).

| Package | |
| --- | --- |
| `nautilus`, `nautilus-data`, `libnautilus-extension4` | the app; they need each other at the same version |
| `gir1.2-nautilus-4.1`, `libnautilus-extension-dev` | for extensions |

A rebuild of Debian's (`+b1`) sorts after `+atoll1`. All five are therefore in Atoll's apt pin
(`atoll/archive/atoll-builds.pref`), like `gnome-calls`.

`atoll-apps` names `nautilus` without a version, so an image takes this one as soon as it is in Atoll's archive.

Not yet tested on a phone.

## Build locally

```sh
podman run --rm -e GLYCIN_DISABLE_SANDBOX=i-know-the-risks -v "$PWD":/src:Z debian:sid \
	sh /src/atoll/files/build.sh /src/out
```

Glycin, which loads pictures, cannot start its sandbox in a rootless Podman container; without the variable `test-image` and
`test-thumbnails` fail there. The workflow does not need it.

## Release

Release Priel first (`pkg/atoll-priel/<version>`, see [its README](../priel/README.md)): the package does not install
without the `libpriel-0-0` it was built with (0.0.9). Then the tag `pkg/atoll-files/<version>` (`VERSION` in `build.sh`) publishes the debs,
`SHA256SUMS` and the source tarball as a GitHub release.
