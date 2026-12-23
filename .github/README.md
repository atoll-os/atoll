# Atoll

**Atoll is an OS for desktop and phone, on Debian sid and GNOME Shell Mobile today (Fedora Atomic after Preview 1), with GNOME's own look.** It is a fork of
[VibeOS](https://github.com/pulpoff/vibeos) that stays merged with it: the system underneath
(kernels, firmware, `patches/`, gnome-shell-mobile and mutter-mobile, the image build) is VibeOS's,
and our fixes to it go back to VibeOS as pull requests. What Atoll changes is on top:

- GNOME Mobile's own UI with Adwaita, made touch-ready with
  [Priel](https://github.com/atoll-os/priel), instead of a Material look;
- the phone functions of VibeOS's shell extension (always-on display, haptics, the Bluetooth agent,
  charging, …) without its home screen, dock and shade;
- GNOME's apps (GNOME Web, Files, Console, Calculator, Weather, Contacts, Software) in place of VibeOS's in the Atoll
  session, changed through patch queues, plus [Curlew](https://github.com/JumpLink/curlew) for
  messages and [Lotsman](https://github.com/JumpLink/lotsman) as the voice assistant;
- Firefox ESR with postmarketOS's mobile configuration as the second browser (GNOME Web is the default);
- Flatpak with Flathub and FlatPark configured by default.

## Philosophy

Atoll builds **adaptive apps**: one app that works from the phone to the desktop. GNOME started
this with libadwaita (breakpoints, adaptive widgets). Atoll continues it with the help of AI,
polishes it, and makes GNOME usable on a phone. On the desktop GNOME is ready; on the phone it is
not yet. Atoll is meant for both, and must work well on both. The OnePlus 6T is the first phone and
the reference device, not the only target.

Preview 1 is on Debian sid. After it, Atoll moves to Fedora Atomic, with image-based updates. The phone's device layer builds on Pocketblue's SDM845 work.

## Status

Just started (December 2026). This repository is VibeOS's `main` plus Atoll's own parts below.
VibeOS's [README](../README.md) describes the system as it is today. The devices:

| Device | Kernel | State |
| --- | --- | --- |
| OnePlus 6T (`fajita`, arm64) | [linux-fajita](https://github.com/atoll-os/linux-fajita) | the first device |
| HTC One M7 (`m7ul`, armhf) | [linux-m7](https://github.com/atoll-os/linux-m7) | early port: the session runs on the panel, its root over NFS from a host on USB; the armhf packages are built locally and are not in the archive yet |

## Atoll's own parts

| | |
| --- | --- |
| `atoll/` | the Debian source package `atoll`, kept apart from VibeOS's `debian/` |
| `atoll-archive-keyring` | Atoll's apt archive ([atoll-os/atoll-archive](https://github.com/atoll-os/atoll-archive), on GitHub Pages) as an apt source, with the key that signs it; `atoll/tests/archive-keyring.sh` pins the key's fingerprint. A tag `atoll/<version>` publishes the packages as a release (`.github/workflows/release.yml`), and the archive takes them from there |
| `atoll-flatpak-defaults` | Flathub and FlatPark as Flatpak remotes of the system installation, added once (a remote you delete stays deleted), and GNOME Software with its Flatpak plugin as the software center for Flatpaks only (it conflicts with `gnome-software-plugin-deb`, so no PackageKit and no apt updates); `atoll/image/make-kit.sh` makes the image kit that keeps them; `atoll/tests/flatpak-remotes.sh` and `software-center.sh` check it |
| `atoll-location` | where a phone's position comes from: its own GPS, with the satellites' orbits fetched for a Qualcomm modem; [`atoll/location`](../atoll/location/README.md) says what goes out and how to turn on Wi-Fi positioning |
| `atoll-phone` | settings for a phone's sound, Bluetooth, cover, storage and folders, for arm64 and armhf alone: pairing always asks, a call goes to the car or headset, media, the ringtone and the alarm have a volume each; `atoll/tests/bluetooth-dropins.sh`, `atoll/tests/call-routing.sh`, `atoll/tests/role-volumes.sh`, `atoll/tests/media-volume.sh` and `atoll/tests/phone-files.sh` check it |
| `atoll-updates` | system updates while Debian is the base: looked for once a day on a network that is not metered, announced in a notification, installed with `unattended-upgrades`, which never removes a package; [`atoll/updates`](../atoll/updates/README.md) says why this way, and that the 6T's kernel does not come with it |
| `atoll-session` | Atoll as a session GDM offers next to VibeOS's: GNOME Shell Mobile in the `atoll` mode, which turns on `shell@atoll` and nothing else; `atoll/tests/session-mode.sh` starts a headless GNOME Shell in that mode |
| `gnome-shell-extension-atoll` | `atoll/shell-atoll/`: the phone functions of VibeOS's extension, imported from its installed modules, without its look (two modules so far) |

Build the packages on Debian sid: `cd atoll && dpkg-buildpackage -us -uc -b`.

Try the session without a phone: [`atoll/sim`](../atoll/sim/README.md) runs it in a container,
with a remote control and an MCP server for agents.

How the shipped GNOME apps do on a phone, and which ones Atoll forks in which order:
[`atoll/docs/mobile-apps.md`](../atoll/docs/mobile-apps.md).

## Branches and merging

- `main`: Atoll. VibeOS's `main` is merged into it regularly.
- Fixes meant for VibeOS are made on a branch from VibeOS's `main`, one fix per pull request with
  its test, and offered at [pulpoff/vibeos](https://github.com/pulpoff/vibeos).
- This README lives in `.github/` so that VibeOS's own `README.md` stays unchanged and merges
  without conflicts.

## Licence

MIT, see [LICENSE](../LICENSE), unless a file or patch says otherwise. VibeOS's part of this tree was taken while VibeOS
was MIT. VibeOS today is GPL-3.0-or-later (libraries LGPL-2.1-or-later, shell extension GPL-2.0-or-later), and what
Atoll takes from it now keeps that licence: [`atoll/docs/plans/vibeos-resync.md`](../atoll/docs/plans/vibeos-resync.md).
