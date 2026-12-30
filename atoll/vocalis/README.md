# vocalis

Vocalis, GNOME's sound recorder, from the [atoll-os/vocalis](https://github.com/atoll-os/vocalis) fork
(GPL-2.0-or-later), built for Debian sid. The fork is upstream's 1.0.0 with later translations plus the commits in its
`PATCHES.md`: a button for the thumb, swipe to delete with undo, a waveform to drag, and recordings that survive a call,
a full storage and an app that ends in the middle. What changes, why, and what was measured is in the fork's
`docs/atoll-mobile.md`.

Debian has no Vocalis, so `debian/` is here. `build.sh` first builds Priel's packages with `../priel/build.sh`, then takes
the fork at a pinned commit, builds it with the fork's tests, and writes the source tarball. Vocalis is JavaScript: one
package for all architectures. `vocalis` is in Atoll's apt pin (`atoll/archive/atoll-builds.pref`), so that a package of
Debian's does not replace it one day.

`test.sh` installs the package in a fresh container, starts it, records a tone from a sound server without devices,
kills it in the middle and looks at what is left.

## Beside Debian's Sound Recorder

Vocalis is the successor of `gnome-sound-recorder` 43~beta with another application ID (`app.drey.Vocalis`), command and
folder. No file is in both packages, so there is no `Conflicts` and no `Replaces`: who has recordings in the old app
(`~/.local/share/org.gnome.SoundRecorder`) keeps it. Vocalis does not take them over. They are plain files, and copying
them into `~/.local/share/app.drey.Vocalis` is enough.

## On a phone

Not yet tested on a phone. `check-phone.sh` looks at what a phone needs for it in a few seconds. It records and plays
nothing. The rest is for a person:

1. Record, lock the screen for a minute, unlock: the time went on, and the notification has "Pause" and "Stop".
2. Call the phone while it records: it pauses with a banner, and what came before the call is there.
3. With a Bluetooth headset connected: which microphone records, and does Settings (in the app) change it?
4. Share as an email, and "Open With…".

## Build locally

```sh
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/vocalis/build.sh /src/out
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/vocalis/test.sh /src/out
```

## Release

Priel 0.0.9 has to be in Atoll's archive first (`pkg/atoll-priel/<version>`, see [its README](../priel/README.md)). Then
the tag `pkg/atoll-vocalis/<version>` (`VERSION` in `build.sh`) publishes the deb, `SHA256SUMS` and the source tarball as a
GitHub release.
