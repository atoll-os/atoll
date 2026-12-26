# settings

GNOME Settings from the [atoll-os/gnome-control-center](https://github.com/atoll-os/gnome-control-center) fork
(GPL-2.0-or-later), built for Debian sid on arm64 and amd64. The fork is upstream's `51.1` plus the commits in its
`PATCHES.md`: the Users panel's password dialog changes the user's own lock-screen PIN or password through Atoll's
`atoll-set-own-password` (via pkexec) and `atoll-keyring-rekey` (`atoll/password/`) instead of `passwd`, which refuses a
four-digit PIN. It accepts a PIN of 4 to 12 digits, keeps pwquality's rules for passwords and shows the helpers' errors in
the dialog. Without `/usr/libexec/atoll-set-own-password` the dialog behaves as upstream.

The Sound panel starts with a row that picks between Sound, Vibrate and Silent and a slider for the strength of the
vibration. They write feedbackd's `max-haptic-strength` and `profile` and show only
where feedbackd's schema is installed, so a desktop without feedbackd is as upstream.

The Sound panel's "Sounds" group has two switches, "Charging Sounds" and "Lock Sounds". They write
`org.gnome.shell.extensions.atoll`'s `charging-sounds` and `lock-sounds` (`shell-atoll/chargesound.js`, `locksound.js`),
and each shows only where that schema and its key are installed.

The Sound panel's "Ringtone and Alarm" group has a slider for each volume and plays the sound as the slider moves. They set
WirePlumber's sinks for the two roles (`input.loopback.sink.role.*`). While the media volume is apart from the output's, the
output slider is for the media volume. Without those sinks the panel is as upstream.

The Wi-Fi hotspot dialog has a "Band" row that picks between Automatic, 2.4 GHz and 5 GHz. It writes NetworkManager's
`802-11-wireless` `band` property on the hotspot connection, so the band is saved with the hotspot and read back when the
dialog opens.

The Keyboard panel has an "On-Screen Keyboard" group with three switches: "Show Word Suggestions", "Auto-Correction" and
"Period with Double Space". They write `org.gnome.shell.extensions.atoll`'s `word-suggestions`, `autocorrect` and
`double-space-period`. Each shows only where that schema has its key, so a desktop without Atoll's shell is as upstream. The
auto-correction is greyed out while the word suggestions are off, as the shell corrects nothing without them.

The panels are made to fit a window 360 px wide: rows show their whole value, and the network details and the mobile
network's dialogs are sheets. The form for 802.1X (libnma's) is still wider and scrolls. With large text a
dialog with a button on each side of its title leaves the title out. Where hostnamed says the chassis is a `handset`, Color
Management and Multitasking are only in the search, and the screen can also blank after 15 and 30 seconds. In a narrow window
the search entry is below the list, and the buttons in the header bars take a finger on 44 px, with [Priel](../priel/README.md)'s
`priel-touch`.

The Screen Lock page has a row "Change PIN or Password", which opens the Users page's dialog for the own account. It shows
only where `/usr/libexec/atoll-set-own-password` is installed. The Displays panel has a switch "Rotation Button" below "Auto
Rotate". It writes `org.gnome.shell.extensions.atoll`'s `suggest-rotation`, shows only where that schema and key are
installed and can be used while Auto Rotate is off.

`build.sh` builds Priel first, which is not in Debian (its packages are in `priel/` of the output, and have a release of
their own), clones the fork at a pinned commit, adds upstream's `gvc` and `libgxdp` subprojects at the commits 51.1 pins (a git archive of
the fork has no submodules), takes Debian's own `debian/` directory of the same upstream release (checked against a
sha256) and applies its patches to the tree, adds a changelog entry and builds Debian's packages. The packages have
Debian's names at Debian's version plus `+atollN`, so they replace Debian's own. The git tag and the file names leave out
Debian's epoch (`1:`), because a tag cannot hold a colon.

The fork's own test (`meson test test-atoll-password`, fake `pkexec`, helper and keyring helper) is not run by `build.sh`
(`nocheck`); upstream's `test-keyboard` fails in a bare container (no `en_US.UTF-8` locale).

The settings role in `atoll/session/apps` is switched to this package (`atoll-apps` depends on its version). VibeOS's
`vibeos-settings` conflicts with GNOME Settings and ships its command, desktop entry and D-Bus service, so Atoll's image
installs a repack of it: `repack-vibeos-settings.sh` (tested by `atoll/tests/repack-settings.sh`) makes
`vibeos-settings 1:0.1.8+atoll1` without Conflicts, Replaces and Provides and without `/usr/bin/gnome-control-center`,
`org.gnome.Settings.desktop`, `org.gnome.Settings.service` and the `gnome-*-panel.desktop` entries. The fork owns those;
VibeOS Settings keeps `/usr/bin/vibeos-settings`, `vibeos.Settings.desktop` and the service `vibeos.Settings`. The Atoll
session hides VibeOS Settings (`hide settings` in the table) and its shell never starts it
(`atoll/tests/settings-launch.sh`), so it never claims `org.gnome.Settings`, which VibeOS Settings' own code does while
it runs. The fork lacks what VibeOS Settings has beyond GNOME's (the network mode, wallpaper and parallax sets, icon
packs): those are ported later.

## Build locally

```sh
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/settings/build.sh /src/out
```

## Release

Tag `pkg/atoll-settings/<version>` (`VERSION` in `build.sh`) publishes the debs, `SHA256SUMS` and the source tarball as a
GitHub release.
