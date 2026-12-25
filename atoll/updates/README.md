# System updates (`atoll-updates`)

How a phone or computer with Atoll gets new versions of its Debian packages. This is the way for as long as Debian sid
is the base (Preview 1); Fedora Atomic's image-based updates come after it.

| When | What |
| --- | --- |
| once a day, on a network that is not metered, while the device is up (it is never woken for it) | the package lists are fetched, and the updates downloaded; nothing is installed |
| updates are waiting | a notification says how many: security fixes, Atoll's, Debian's, how many are held back, and how many are not downloaded yet. Its button is "Install" |
| a person asks for it (the refresh button of Updates in Software) | the same look now, however short ago the last one was. On a metered network, below 40 % of battery without a charger, or while another program installs, it does not look and says why in the state (`problem`); the timer makes up for it |
| "Install", or `Automatic=yes` in `/etc/atoll/updates.conf` and a charger | the updates are installed in the background, in small steps; the phone stays usable, and does not suspend meanwhile |
| below 40 % of battery without a charger, below 15 % with one | the installation does not begin; one that is under way ends after the step it is in |
| a call is active or rings | the installation does not begin: `Automatic=yes` tries again three hours later, "Install" says so and stays. A call that comes meanwhile ends it after its step, if ModemManager or NetworkManager is still to come |
| the power went away in the middle | the next start finishes the interrupted step before the login screen |

A notification a person closed comes back the next day when a security fix or an update of Atoll's is in it, otherwise
after a week. A tap on it opens Updates in Software, which has an entry for the system; without Software it is said
again. Software itself sends no notification about the system. Packages installed another way (apt or dpkg in a
terminal, a script) are noticed: `atoll-updates-count.path` counts again after it, without a network, and the
notification goes when its numbers no longer hold. After an installation it asks for a restart when a program that runs
still has the old files.

**Held back** is an update `unattended-upgrades` had before it and left out, in that very version: it would remove a
package, it does not fit the others yet, or it is on the list of packages never touched. **Not downloaded yet** is one
that is only in apt's lists, because somebody else ran `apt-get update` after the last look, or because its download
failed. It comes with the next look, and nothing is wrong with it. When the downloads of a look fail,
`unattended-upgrades` does not say what it left out: only what an earlier look knew in the same version is called held
back then.

## What does the work

Debian's `unattended-upgrades` chooses, downloads and installs, set up by `52atoll-updates`:

- **It never removes a package.** A step whose solution removes something is left out, and the rest goes on; the
  notification counts what was left out. sid has such updates often, while a library moves to a new version.
- **Only signed archives apt is set up with**, and of those only Debian sid's and Atoll's. VibeOS's archive is no
  source of updates.
- **A hold (`apt-mark hold`) or a pin stays**, and there is no list of its own beside them. The log names each such
  package with the newer version there is, and the notification counts those that miss a security fix by it.
- `atoll-device-*`, `vibeos-device-*` and `atoll-kernel-*` are never touched (below).

`atoll-updates` (root, from systemd) adds what it does not have: when to look, the three groups, a phone's battery and
charger, dpkg's repair at the next start. It takes no package name and no option from anybody. The notification's button
runs `pkexec atoll-updates-start`, which takes no argument and starts one unit; the person at the device needs no
password for it, a login from outside cannot do it at all. `pkexec atoll-updates-look` is the same for a look now, with
`atoll-updates-look.service` and a polkit action of its own.

Why not something else:

- **PackageKit** (GNOME Software's update page, and its offline update at a restart) refuses the whole update as soon as
  one package in it needs a removal (1.4.1), so in sid security fixes would wait with it. Offline, the phone cannot be
  called while it installs, and it needs one more restart. Its GNOME Software plugin is left out of Atoll on purpose
  (`atoll-flatpak-defaults`). The system's entry in Software is Atoll's own plugin (`atoll/software-next`): it shows the
  state below and starts the two units, and chooses nothing itself.
- **apt's own timers** fetch the lists on mobile data too, and with `unattended-upgrades`' default they install without
  asking. `52atoll-updates` turns them off.
- **debsecan** brings cron and a mail server along. `atoll-updates` reads the same list of Debian's security tracker,
  as a whole, so that nothing about the device's packages goes out. It only decides what the notification calls a
  security update: sid has no security archive.

## What does not come this way

- **The kernel of the OnePlus 6T, its device tree and initramfs.** They are one Android boot image in the partition
  `boot_a`, which no package writes; `sudo atoll-kernel write` does. The firmware, the modem's too, is in the package
  `vibeos-device-nura-oneplus-fajita` out of the device zip, each kernel's modules and boot image in an `atoll-kernel-*`
  beside it. They are in no apt archive, and `unattended-upgrades` is told to leave them alone, because modules without their kernel would leave the phone without modem and Wi-Fi. So the updates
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
sudo systemctl start atoll-updates-look                    # look now, what Software's refresh button does
sudo systemctl start atoll-updates-install                 # what "Install" does
```

Tests: `atoll/tests/updates.sh` (real apt, dpkg and `unattended-upgrades` on archives of its own, in a container) and
`atoll/tests/updates-notify.sh` (the notification). Not covered by them: systemd running the units, polkit's answer, a
real battery, a restart after a real power loss.

## The state, for programs that show it

`/var/lib/atoll-updates/state.json` is readable for everyone and replaced as a whole, so watch its directory or let GIO do it.

| Key | What |
| --- | --- |
| `waiting` | `security`, `atoll`, `debian`: names of what "Install" installs |
| `held`, `undownloaded`, `unfixed` | names: held back, not downloaded yet, without their security fix for now |
| `size` | bytes of what is waiting |
| `checked` | when the last complete look was (seconds since 1970) |
| `looking` | the boot id while it looks; another boot's is an old one |
| `installing` | true while it installs |
| `problem` | why the last look did not come to its end: `metered`, `battery`, `sources`, `busy`, or null |
| `last` | the last installation: `time`, `count`, `result` (`done`, `repaired`, `stopped`, `battery`, `call`, `busy`, `space`, `failed`, `broken`) |
| `restart` | the boot id in which a restart became needed; another boot's is over |
| `stale` | no complete look for a week |
