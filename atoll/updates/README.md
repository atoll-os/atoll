# System updates (`atoll-updates`)

How a phone or computer with Atoll gets new versions of its Debian packages. This is the way for as long as Debian sid
is the base (Preview 1); Fedora Atomic's image-based updates come after it.

| When | What |
| --- | --- |
| once a day, on a network that is not metered, while the device is up (it is never woken for it) | the package lists are fetched, and the updates downloaded; nothing is installed |
| updates are waiting | a notification says how many: security fixes, Atoll's, Debian's, and how many are held back. Its button is "Install" |
| "Install", or `Automatic=yes` in `/etc/atoll/updates.conf` and a charger | the updates are installed in the background, in small steps; the phone stays usable, and does not suspend meanwhile |
| below 40 % of battery without a charger, below 15 % with one | the installation does not begin; one that is under way ends after the step it is in |
| a call is active or rings | the installation does not begin: `Automatic=yes` tries again three hours later, "Install" says so and stays. A call that comes meanwhile ends it after its step, if ModemManager or NetworkManager is still to come |
| the power went away in the middle | the next start finishes the interrupted step before the login screen |

A notification a person closed comes back the next day when a security fix or an update of Atoll's is in it, otherwise
after a week. Packages installed another way (apt or dpkg in a terminal, a script) are noticed: `atoll-updates-count.path`
counts again after it, without a network, and the notification goes when its numbers no longer hold. After an installation it asks for a restart when a program that runs still has the old files.

## What does the work

Debian's `unattended-upgrades` chooses, downloads and installs, set up by `52atoll-updates`:

- **It never removes a package.** A step whose solution removes something is left out, and the rest goes on; the
  notification counts what was left out. sid has such updates often, while a library moves to a new version.
- **Only signed archives apt is set up with**, and of those only Debian sid's and Atoll's. VibeOS's archive is no
  source of updates.
- **A hold (`apt-mark hold`) or a pin stays**, and there is no list of its own beside them. The log names each such
  package with the newer version there is, and the notification counts those that miss a security fix by it.
- `atoll-device-*` and `vibeos-device-*` are never touched (below).

`atoll-updates` (root, from systemd) adds what it does not have: when to look, the three groups, a phone's battery and
charger, dpkg's repair at the next start. It takes no package name and no option from anybody. The notification's button
runs `pkexec atoll-updates-start`, which takes no argument and starts one unit; the person at the device needs no
password for it, a login from outside cannot do it at all.

Why not something else:

- **PackageKit** (GNOME Software's update page, and its offline update at a restart) refuses the whole update as soon as
  one package in it needs a removal (1.4.1), so in sid security fixes would wait with it. Offline, the phone cannot be
  called while it installs, and it needs one more restart. Its GNOME Software plugin is left out of Atoll on purpose
  (`atoll-flatpak-defaults`).
- **apt's own timers** fetch the lists on mobile data too, and with `unattended-upgrades`' default they install without
  asking. `52atoll-updates` turns them off.
- **debsecan** brings cron and a mail server along. `atoll-updates` reads the same list of Debian's security tracker,
  as a whole, so that nothing about the device's packages goes out. It only decides what the notification calls a
  security update: sid has no security archive.

## What does not come this way

- **The kernel of the OnePlus 6T, its device tree and initramfs.** They are one Android boot image in the partition
  `boot_a`, which no package writes. The kernel's modules and the firmware, the modem's too, are in the package
  `vibeos-device-nura-oneplus-fajita` out of the device zip; it is in no apt archive, and `unattended-upgrades` is told
  to leave it alone, because modules without their kernel would leave the phone without modem and Wi-Fi. So the updates
  here cannot break them, **and kernel security fixes need a new device zip**. The programs for the modem (`qrtr`,
  `rmtfs`, `tqftpserv` and others) are held by the phone's first boot; ModemManager and NetworkManager are Atoll's builds.
- **Debian's versions of a package with a pinned build** (`atoll-builds.pref`: Atoll's libcamera, ModemManager,
  NetworkManager and others). One that lacks a security fix by it is counted in the notification.
- Flatpaks: GNOME Software updates them.

An update of ModemManager or NetworkManager restarts its service, which ends a call or the connection. A call that comes
while that very step runs, or in the five seconds before it, is not saved. Calls of apps (VoIP) are not looked for.

## Looking into it

```sh
cat /var/lib/atoll-updates/state.json                      # what is waiting, held back, how the last one ended
journalctl -u 'atoll-updates-*'                            # what was done
less /var/log/unattended-upgrades/unattended-upgrades-dpkg.log
sudo rm /var/lib/atoll-updates/state.json; sudo systemctl start atoll-updates-check   # look now, not tomorrow
sudo systemctl start atoll-updates-install                 # what "Install" does
```

Tests: `atoll/tests/updates.sh` (real apt, dpkg and `unattended-upgrades` on archives of its own, in a container) and
`atoll/tests/updates-notify.sh` (the notification). Not covered by them: systemd running the units, polkit's answer, a
real battery, a restart after a real power loss.
