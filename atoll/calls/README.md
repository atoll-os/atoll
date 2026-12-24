# calls

GNOME Calls from the [atoll-os/calls](https://github.com/atoll-os/calls) fork (GPL-3.0-or-later), built for Debian sid
on arm64 and amd64. The fork is upstream's `v51.1` plus the commits in its `PATCHES.md`; today those are the libcall-ui
wrap below, an app ID of its own for the call window (`org.gnome.Calls.CallWindow`), the emergency numbers over D-Bus,
numbers that were copied with invisible characters (they lost their "+"), and a call window, a history, contacts and a
dial pad made for a phone. With [Priel](../priel) a swipe on a row of the history writes a message or deletes, and a long press
opens a menu. No swipe calls: a short jerk is a swipe for Priel (atoll-os/priel#27), and nobody can take a call back.
Atoll's lock screen shows only a window with that ID, and only during a call, so the dial pad, history and contacts stay
behind the lock (`atoll/tests/call-lock.sh`). Release it together with atoll-mobile-shell `+atoll15`: with an older
shell this Calls does not show over the lock screen, and the newer shell `Breaks` an older Calls.

Calls is a GTK4/libadwaita phone app. Its `org.gnome.Calls.Call` D-Bus objects are what the shell's proximity code
already watches, and VibeOS's own dialer is not Adwaita. That is why Atoll moves its phone app here.

`build.sh` first builds Priel's packages with `../priel/build.sh`, because Debian has none, and fails if Calls is not
linked to Priel or does not ask for 0.0.3: before that a swipe could act on another row. Then it clones the fork at a
pinned commit, takes Debian's own `debian/` directory of the same upstream release (checked against a sha256), adds a
changelog entry and builds. Unlike clocks, Debian's `debian/patches` are kept: two quilt patches that disable tests
(`application`, the flaky `sip`). `build.sh` checks with `patch --dry-run` that they apply on the fork, then
`dpkg-buildpackage` applies them as Debian does. The package has Debian's name at Debian's version plus `+atollN`, so it
replaces Debian's own.

`libcall-ui`, which upstream pulls as a meson wrap, is fetched at the wrap's pinned revision and also goes into the
source tarball. The fork's wrap points to [atoll-os/libcall-ui](https://github.com/atoll-os/libcall-ui) (branch
`atoll-51`, its `PATCHES.md` lists the commits). The speaker button is there: upstream's only working backend is
callaudiod, which switches the port of the active sink and never the card profile, but the 6T's UCM Voice Call verb
(atoll PR #176) has the earpiece and the loudspeaker as two card profiles. The fork adds a WirePlumber audio handler
(upstream's draft MR 104, plus Atoll's changes), which switches the card between "Voice Call (Earpiece, Mic)" and
"Voice Call (Mic, Speaker)". libcall-ui takes it when it is built with WirePlumber and the WirePlumber library is newer
than 0.5.10 (callaudiod's own limit); `CUI_AUDIO_HANDLER=callaudiod` or `=wireplumber` chooses by hand. Debian's
build-dependencies do not know it, so `build.sh` installs `libwireplumber-0.5-dev` and fails the build if
`gnome-calls` does not link `libwireplumber-0.5`; the package then depends on `libwireplumber-0.5-0`.
Speaker and mute are not handled for calls that are not cellular (SIP): see libcall-ui's `PATCHES.md`.
Not yet tested on a phone.

The fork's tests run in the package build, but for `application` and `sip`, which Debian's patches take out.

Not switched yet: `gnome-calls` is not in `atoll-apps` and the `dialer` role in `atoll/session/apps` stays `later`
until a call test on the OnePlus 6T.

## Build locally

```sh
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/calls/build.sh /src/out
```

## Release

Release Priel first (`pkg/atoll-priel/<version>`, see [its README](../priel/README.md)): the package does not install
without `libpriel-0-0`. Then tag `pkg/atoll-calls/<version>` (`VERSION` in `build.sh`) publishes the deb, `SHA256SUMS`
and the source tarball as a GitHub release.