# snapshot

GNOME Camera from the [atoll-os/snapshot](https://github.com/atoll-os/snapshot) fork (GPL-3.0-or-later), built for
Debian sid on arm64 and amd64. The fork is upstream's `51.0` plus the commits in its `PATCHES.md`: upright photos and
videos, zoom with two fingers, a gallery whose buttons are at the thumb, undo for a deletion, swiping between photo,
video and QR code, a volume key as the shutter, and a camera that is off when nobody sees the viewfinder. What changes and why, and what to try on a
phone, is in the fork's `docs/atoll-mobile.md`.

`build.sh` takes the fork at a pinned commit and Debian's own `debian/` directory of the same upstream release (checked
against a sha256), with Debian's three patches, which fit it to Debian's crates. It adds a changelog entry and two build
dependencies: the features `email` and `open_uri` of `ashpd`, for sharing a picture. The package also depends on
`gstreamer1.0-plugins-ugly`: the fork records with its `x264enc` on ARM, and without it a video on a OnePlus 6T
stutters. Where `atoll-phone`'s udev rule leaves the encoder of the phone's chip open (0.1.40, on a kernel that says it
is safe), it records with that one instead. The fork's unit tests run in the build. The package has Debian's name at
Debian's version plus `+atollN`.

A rebuild of Debian's, `51.0-2+b1`, would sort after `51.0-2+atoll5`. `gnome-snapshot` is therefore in Atoll's apt pin
(`atoll/archive/atoll-builds.pref`), like `gnome-contacts`.

The package breaks `atoll-phone` before 0.1.40, whose udev rule closes the encoder on the OnePlus 6T only. apt upgrades both
together, or keeps the old Camera until the new `atoll-phone` is there. A computer without `atoll-phone` is not concerned.
`upgrade-test.sh DEB` tries that with apt in made-up roots.

The camera role in `atoll/session/apps` names `gnome-snapshot` without a version, so an image takes Debian's until
`atoll-apps` asks for this one.

Photos can have the camera's largest size instead of 1080 lines: the key `large-pictures`, off here and turned on by a device
that was measured with it.

Several lenses at the back are one camera, with buttons for the wide lens and for close-ups, where a device's WirePlumber
rule says which lens is which (`atoll.camera.zoom`, `atoll.camera.macro`). Without such a rule the cameras stay as they were.

Tried on a phone, a Xiaomi Mi 10T Pro: photos, videos, zooming while recording, the three lenses, and front and back. The
rest not yet.

## Build locally

```sh
podman run --rm -v "$PWD":/src:Z debian:sid sh /src/atoll/snapshot/build.sh /src/out
```

## The app with fingers

The workflow also installs the amd64 deb and runs the fork's `tests/phone/run.sh`, from the source tarball: the app in a
headless Mutter of 360x780 with a virtual touchscreen and two test cameras.

## Release

The tag `pkg/atoll-snapshot/<version>` (`VERSION` in `build.sh`) publishes the deb, `SHA256SUMS` and the source tarball
as a GitHub release.
