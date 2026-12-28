# clocks

GNOME Clocks from the [atoll-os/gnome-clocks](https://github.com/atoll-os/gnome-clocks) fork (GPL-2.0-or-later), built
for Debian sid on arm64 and amd64. The fork is upstream's `51.0` plus the commits in its `PATCHES.md`: every enabled
alarm is handed to VibeOS's `vibeos.Wakeup` service, which wakes a sleeping phone for it; a logind sleep inhibitor is
held while one rings. An alarm rings with the sound chosen for it and says the media role `Alarm`, so that it can have a
volume of its own; its preview in the list of sounds plays once and ends when the list is left. What rings has a window
of its own (app ID `org.gnome.clocks.Ringing`), and the app fits 360 px at text size 1.5 (the fork's
`docs/atoll-mobile.md`). An alarm whose time passed between deleting it and Undo does not ring late: it stands at its
next time. With [Priel](../priel) a swipe deletes a row and a long press opens its menu. Without `vibeos.Wakeup` on the
system bus Clocks behaves as upstream.

`build.sh` first builds Priel's packages with `../priel/build.sh`, because Debian has none; it needs Priel 0.0.9 with
`priel-0.vapi` in `libpriel-0-dev`. Then it clones the fork at a pinned commit, takes Debian's own `debian/` directory
of the same upstream release (checked against a sha256), adds a changelog entry, builds with `-Dautostart=true
-Dpriel=enabled` and checks that the deb has the XDG autostart entry and depends on `libpriel-0-0`. That entry starts
`gnome-clocks --gapplication-service` at login: it builds its window hidden only while `vibeos.Wakeup` is on the bus, so
Clocks is running when the phone wakes, and exits after its inactivity timeout otherwise. The package has Debian's name
at Debian's version plus `+atollN`, so it replaces Debian's own.

The fork's own test (`meson test alarm-wakeup`, a fake `vibeos.Wakeup` and logind on a private bus) is not run by
`build.sh` (`nocheck`).

The clock role in `atoll/session/apps` is switched to this package (`atoll-apps` depends on its version). On the 6T
(Atoll 0.1.9), an alarm set 9 minutes ahead woke the suspended phone on the minute and rang (vibeos-wakeup logged the
wake; the alarm was set through gsettings, not in the app's window).

## Build locally

```sh
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/clocks/build.sh /src/out
```

## Release

Release Priel first (`pkg/atoll-priel/<version>`, see [its README](../priel/README.md)): the package does not install
without `libpriel-0-0`. Then tag `pkg/atoll-clocks/<version>` (`VERSION` in `build.sh`) publishes the deb, `SHA256SUMS`
and the source tarball as a GitHub release.
