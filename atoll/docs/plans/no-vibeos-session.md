# The image without VibeOS's session

State (2026-12-23): the moves below are built and part of 0.1.33 (#213, #214, #215, #216), the image still has VibeOS's session.
This is the list from before. It says what the Atoll session still uses from `vibeos-session` and
`gnome-shell-extension-vibeos`, what would move, what can go, and what a person would notice.

Read from this tree and from the released 0.1.8 packages. Nothing was tried on an image or a phone. It counts on #200
(`shell@atoll` without VibeOS's modules) and #204 (`atoll-wakeup` with a unit of its own).

## Packages

| Package | In the image | Why |
| --- | --- | --- |
| `vibeos-session`, `gnome-shell-extension-vibeos` | go | the first depends on the second |
| `vibeos` | goes | metapackage, depends on the extension; `leave-out.sh` stops the build while it is there |
| `vibeos-launcher` | stays for now | only the extension starts it, but it has the schema `vibeos.Shell`, which VibeOS's apps name in their code |
| `vibeos-daemons` | stays | `vibeos-settings` depends on it |
| `vibeos-sandbox`, `vibeos-sounds` | stay | nothing in them needs the two that go |

## Moves to `atoll-session`

Built otherwise in one point: only the parts for GDM, logind's record and the power key went to `atoll-session`. The
others would harm a computer, which has that package too, and are in a new one for phones alone, `atoll-phone`. The
location settings were in `atoll-location` already.

Sources are under `session/`. Each file gets a name of Atoll's, since phones have both packages.

| Source | Without it |
| --- | --- |
| `systemd-system/gdm.service.d/50-vibeos.conf`, `vibeos-wait-session-end`, `vibeos-gdm-timed-login` | After a restart of GDM or a crash of the shell the phone stops at GDM's login screen. `atoll-try-session` restarts GDM. |
| `vibeos-logind-user-refresh`, `.service` | Joining a Wi-Fi network or connecting Bluetooth can ask for a password after the automatic login |
| `systemd-system/bluetooth.service.d`, `systemd-user/obex.service.d` | BlueZ pairs audio devices without a question, and a paired car can read contacts and messages. The image build stops as well: `image/build-system.sh` l. 542 runs `check-bluetooth.py`. |
| `wireplumber/60-vibeos-bluetooth.conf` | A car kit or headset does not show, answer or end the phone's calls; its microphone can become the default |
| `wireplumber/61-vibeos-call-routing.conf`, `scripts/vibeos/call-routing.lua` | An app's call does not go to the car or the headset. Modem calls do not take this way. |
| `wireplumber/60-vibeos-no-v4l2.conf` | One video node that does not open can leave the phone without sound |
| `wireplumber/60-vibeos-web-volume.conf` | A web page starts at the volume an earlier page left |
| `logind.conf.d/vibeos-power-key.conf` | Where Mobian's `mobile-tweaks` is installed, holding the power key for 5 s turns the phone off |
| `logind.conf.d/vibeos-lid.conf` | Closing a cover suspends a tablet. `shell@atoll` does not handle the lid itself. |
| `90-vibeos-internal-storage.rules` | The phone's own partitions show up as drives in Files |
| `geoclue/50-vibeos-location.conf` | Location asks online services again |
| `systemd-user/xdg-user-dirs.service.d`, `user-dirs-update-gtk.service.d` | Documents, Music and the others follow the language, and GNOME asks about renaming them |

Two copies side by side: drop-ins that reset `ExecStart=` and settings that say the same are harmless. Two call routing
scripts would both act on one call, so on a phone with both packages `atoll-phone` turns VibeOS's off.

`atoll/session/62-atoll-headset-output.conf` is Atoll's own already. `atoll/tests/call-routing.sh` runs both together.

## Can go

- The session itself: `modes/vibeos.json`, `sessions/vibeos.session`, `vibeos.desktop`, the `gnome-session@vibeos` drop-ins,
  the default picture.
- `vibeos.service`, `gnome-desktop.service`, `vibeos-dock`, `vibeos-session-language`: a phone without a display manager
  and its docked desktop. The image starts through GDM.
- `scripts/vibeos/ducking.lua`: it turns music down under VibeOS's Navi and Vibe, which the image leaves out already.
- `vibeos-hide-replaced-apps`, `profile.d/vibeos-data-dirs.sh`: `atoll-hide-replaced-apps` and `atoll-data-dirs.sh` do it.
- `90_vibeos.gschema.override`, `lock-enabled=false`: `96_atoll-screen-lock` overrides it. Its other key is a decision, below.
- The `ScreensaverProxy` drop-in. It skips GNOME's service whenever `shell@vibeos` is installed, because that extension
  answers `org.freedesktop.ScreenSaver` itself. The Atoll session does not run the extension and nothing in
  `shell-atoll` takes the name. So today, by the files, an app that keeps the screen on this way cannot. Fixed ahead
  of the rest in the PR of `screensaver-proxy`.
- In Atoll: `org.atoll.SwitchToAtoll.desktop`, for new images. Phones that still have VibeOS's session need it.

## What a person notices

- "Switch Session…" offers Atoll and GNOME. The item stays, because it hides below two sessions only
  (`sessionswitch.js` l. 116). On phones with `atoll-session`, VibeOS is missing from that list already: `atoll-session.preinst`
  diverts its entry. What ends is `atoll-try-session vibeos` over SSH, on new images.
- Apps that keep the screen on through `org.freedesktop.ScreenSaver` can do so, if the point above holds.
- Nothing else, provided that everything in the table has moved.

## Changes to the scripts

- `atoll/image/left-out.atoll`: three lines.
- `atoll/image/check-image.sh` l. 56 and 105–107: no longer ask for `vibeos-session` and `vibeos.desktop.atoll-hidden`; ask
  for the moved files instead.
- `atoll/image/desktop.sh` l. 52: the stand-in for the extension goes with the first archive that has #200.
- `atoll/sim/Containerfile.debian` l. 18: installs the extension; whether the simulator lacks something without it is not
  checked.
- `atoll/debian/atoll-session.preinst`: the diversion stays, for phones that have the package.

## Phones already installed

An update removes nothing. By hand it is `sudo apt remove vibeos vibeos-session gnome-shell-extension-vibeos`.
**Not safe today:** everything in the table goes with it. Safe once an `atoll-session` with those parts is installed.

## Decisions

1. Open: VibeOS's session leaves the image. That ends the way back to it on a new installation.
2. Decided: the dark style stays. `color-scheme='prefer-dark'` comes from `90_vibeos.gschema.override` alone and moves to an
   override of Atoll's.
3. `.deb` files stay with VibeOS's App Installer. GNOME Software cannot take them: it is there for Flatpaks only, and
   `atoll-flatpak-defaults` conflicts with `gnome-software-plugin-deb`. `vibeos-installer` stays in the image and names both
   file types in its desktop file, so it may be found without `/etc/xdg/gnome-mimeapps.list`; that is not checked. If it is
   not, the two lines go into Atoll's list.
