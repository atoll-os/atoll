# Which parts of Atoll need a phone

Atoll is becoming a distribution for desktop and phone. This file lists the parts that assume a
OnePlus 6T, and says what a desktop or laptop needs instead.

I read the code under `atoll/` in this tree. Parts that the extension imports from the installed
`shell@vibeos` extension live in another repository; their rows say `unclear`, with what
`extension.js` says about them as the only source. Every other row comes from the file named.

Classes: `phone-only` (wrong or meaningless without phone hardware or the phone image design),
`both` (fine on a desktop as it is), `unclear` (not read or not decidable from this tree).

## Shell parts (shell@atoll's own)

| Part | What it does | Why phone-only or fine on desktop | Desktop needs | Class | File |
| --- | --- | --- | --- | --- | --- |
| First PIN | A dialog over the lock screen of a freshly installed phone asks for a PIN, because the image carries a password that VibeOS's README publishes | Runs only while `/var/lib/atoll/screen-lock/<user>` says `first`, which `image/system.sh` writes. A desktop install has no such mark | No-op: nothing runs without the mark | phone-only | `atoll/shell-atoll/firstpin.js` |
| Flashlight | A quick-settings tile lights the torch LED through logind's SetBrightness | `findTorch()` finds no `torch` or `flash` LED on a desktop, and then no toggle is created | No-op | phone-only | `atoll/shell-atoll/flashlight.js`, `atoll/shell-atoll/flashlighttoggle.js` |
| Location | A quick-settings tile over `org.gnome.system.location enabled`, Settings' Location Services switch, through the shell's own GeoClue agent. "In use" while GeoClue says so; on the lock screen it shows and does not answer | Nothing phone-specific: the switch is a computer's as well. The tile comes only where GeoClue is installed | Keep | both | `atoll/shell-atoll/locationtile.js` |
| Stay Awake | One suspend inhibitor and one hook on the power key (it locks instead) for every reason to stay awake: the quick-settings toggle, an MPRIS player that plays (and three minutes after a pause), a hotspot that is on, and on a phone the charger or a USB cable while GNOME's Automatic Suspend is off for it (`sleep-inactive-ac-type`, also a switch in the tile's menu). Shows who else holds the machine awake | No hardware behind it; suspend inhibition and the power key behave the same on a laptop. The hotspot reason comes with the phone's Hotspot tile; a computer's power key stays as it is when plugged in, and its tile has no menu | Keep | both | `atoll/shell-atoll/stayawake.js`, `atoll/shell-atoll/stayawaketoggle.js` |
| Lit by a notification | A notification, a call or an alarm turns the panel on also when the power key had turned it off on the lit lock screen, which gsd-power does not know of; 15 s later it goes off again unless the machine is used or unlocked. At the ear it stays dark | The power key darkens the lit lock screen of a computer the same way while Stay Awake holds it | Keep | both | `atoll/shell-atoll/wakescreen.js` |
| Lit while it rings | The lock screen stays on while a call rings in or an alarm or a timer sounds, and goes off as ever afterwards. Not at the ear, and not after the power key | Needs ModemManager or GNOME Calls and the phone's sound roles; a computer is no phone to pick up | Keep | phone-only | `atoll/shell-atoll/ringscreen.js` |
| Media in calls | Every MPRIS player that plays is paused when a call rings in or is dialed (ModemManager's calls, and GNOME Calls' own, so also SIP ones), and plays on 1.5 s after the last call, unless it was touched meanwhile, or played on headphones (Bluetooth, USB, a jack) that are gone then. What is started during the call stays on. No switch. A player that cannot pause, or an app without MPRIS, goes on (#306) | A computer with a modem or with SIP in Calls has calls too; without one the part does nothing. Browser and meeting apps' calls are not seen. Where the shell has its extensions off while locked (Debian's), a lock during the call ends the part, and the media stays paused | Keep | both | `atoll/shell-atoll/callpause.js` |
| Privacy switches | Settings' Microphone and Camera switches (Security and privacy) reach every app: they are mirrored into the permission store, which the sandbox's WirePlumber script watches, so that a blocked microphone or camera is not given to any app | Nothing phone-specific: a desktop has a microphone and a camera as well. The store and the script come from the phone's sandbox package, which a desktop install does not have: without them the switch changes nothing | Keep; decide whether a desktop install wants the microphone switch at all | both | `atoll/shell-atoll/privacy.js`, `atoll/shell-atoll/privacyindicator.js` |
| Proximity | During a call (ModemManager's call state) claims iio-sensor-proxy's proximity sensor, turns the panel off and makes touch deaf while the phone is near, on again away from it, when the call ends and when the sensor's service goes away; the speaker on (the card's Voice Call profile, else callaudiod) keeps the screen on | A call at the ear is a phone's. `chassis.js` leaves it out on a computer; without a usable sensor it is inert and logs once | No-op | phone-only | `atoll/shell-atoll/proximity.js` |
| Rotation suggestion | With Auto Rotate off, a corner button offers to turn the panel the way the device is held | Needs touch mode, a single built-in panel and an app in front. A mouse desktop never sees it; a single-panel touch laptop can | Keep; decide whether `suggest-rotation` should default to off on desktops | both | `atoll/shell-atoll/rotationsuggestion.js`, `atoll/shell-atoll/rotationbutton.js` |
| Restart to Bootloader | A power-menu item reboots with logind's reboot parameter `bootloader` | Shows only when `/proc/device-tree` has `mode-bootloader`; a desktop has no device tree | No-op | phone-only | `atoll/shell-atoll/bootloader.js` |
| Switch Session | A power-menu item runs `atoll-try-session`: it sets the automatic login's session and restarts GDM | Exists because the phone logs in automatically and never shows GDM's chooser. On a desktop it is redundant and restarts GDM, which ends the session | Hide: GDM's own session chooser covers it | phone-only | `atoll/shell-atoll/sessionswitch.js` |
| Keyboard shell | A D-Bus interface (`vibeos.Shell` / `KeyboardOverlap`) for apps that make room for the on-screen keyboard | Only meaningful while GNOME's on-screen keyboard is up; the overlap stays 0 without it | No-op | phone-only | `atoll/shell-atoll/keyboardshell.js` |
| Volume keys for an app | The app in front that asks for them (`vibeos.Shell`'s `TakeVolumeKeys`), such as a camera for its shutter, gets the presses of the volume keys; not on the lock screen, in a call or while something rings | It uses a phone's few buttons; a computer's keyboard has other keys for an app | No-op | phone-only | `atoll/shell-atoll/volumekeys.js` |
| Word suggestions | Fills the on-screen keyboard's suggestion strip from the word lists in `shell-atoll/words/`, corrects a slip at the space or punctuation after it, and makes two spaces a full stop | The strip exists only while the on-screen keyboard is up. A hardware keyboard never shows it | No-op | phone-only | `atoll/shell-atoll/wordsuggestions.js`, `atoll/shell-atoll/oskkeys.js` |
| Workspace leftovers reset | Resets `dynamic-workspaces=false` and `num-workspaces=1` that a VibeOS session left in dconf | Runs only when those exact user values are set, which only a VibeOS session writes | Keep | both | `atoll/shell-atoll/workspaces.js` |
| Locked startup | Holds the shell's startup and locks the screen at every session start | The session starts through automatic login, so it must start locked. Without a lock screen (no GDM) the stage stays hidden and the session is unusable | Different default: lock only after an automatic login, not after a login the user made themselves | phone-only | `atoll/shell-atoll/extension.js` (`holdAtStartup`, `lockAtStartup`) |
| Favourites reset on phone | Clears favourites that GNOME Shell Mobile's app grid dropped when the size class became XSMALL | Active only in the XSMALL (phone) size class | No-op on a desktop size class | phone-only | `atoll/shell-atoll/extension.js` (`forgetFavoritesOnPhone`) |
| Key preview | The letter pressed on the on-screen keyboard shows on a card above the finger, not in password fields | Only fingers cover their keys, and only while the on-screen keyboard is up | No-op | phone-only | `atoll/shell-atoll/keypreview.js` |
| Overview gesture layout | Lays out the overview controls before the first bottom-edge gesture after a held startup | A workaround for GNOME Mobile's gesture and the held startup; guarded, so it does nothing where the pieces are missing | No-op where `holdStartup()` does not exist | phone-only | `atoll/shell-atoll/extension.js` (`layOutBeforeOverviewGesture`) |

## Shell parts from VibeOS's extension

Carried in this tree (`atoll/shell-atoll/`); nothing is imported from `shell@vibeos`. They run on a computer too.

| Part | What it does | Class | File |
| --- | --- | --- | --- |
| componentsync | Turns off shell components the session mode does not list; owns the keyring prompter, so a locked start does not get a standalone prompter with no keyboard | unclear | `atoll/shell-atoll/componentsync.js` |
| gc | Moves the JavaScript heap collection to a moment the screen is still | unclear | `atoll/shell-atoll/gc.js` |
| mipmaps | Skips mipmap rebuilds for windows drawn small | unclear | `atoll/shell-atoll/mipmaps.js` |
| framelog | Writes frame times to the journal while a runtime file exists | both | `atoll/shell-atoll/framelog.js` |
| oskfocus | Opens the on-screen keyboard for a tapped text field, also where the app never asks | unclear (the purpose is touch-only) | `atoll/shell-atoll/oskfocus.js` |
| keyhaptics | Starts feedbackd; the on-screen keyboard's keys tick under the finger, and so do the steps of the text cursor when a finger slides on the space bar | unclear (without a motor nothing ticks) | `atoll/shell-atoll/keyhaptics.js` |
| keyboardmotion | The keyboard's slide, told to apps by keyboardshell.js | phone-only | `atoll/shell-atoll/keyboardmotion.js` |
| turns | The phone turn math the rotation suggestion uses | unclear | `atoll/shell-atoll/turns.js` |

## Packages and services

| Part | What it does | Why phone-only or fine on desktop | Desktop needs | Class | File |
| --- | --- | --- | --- | --- | --- |
| atoll-session | The GNOME session, its mode file, the alarm migration unit, the session drop-ins | No phone hardware behind it; the automatic login and the locked start are image settings, not the package | Keep; decide automatic login separately | both | `atoll/debian/control`, `atoll/debian/atoll-session.install` |
| gnome-shell-extension-atoll | The extension above | Depends on gnome-shell 51.x; never enabled together with VibeOS's `shell@vibeos` | Keep | both | `atoll/debian/control` |
| atoll-password | `atoll-set-own-password` (a PIN without passwd's length rules), `atoll-keyring-rekey`, `atoll-initial-setup-password`; the polkit grant reaches an active local session only | A PIN through PAM works on a desktop the same way; the grant refuses ssh and background sessions | Keep where desktop users get PINs; otherwise optional | both | `atoll/debian/control`, `atoll/password/` |
| atoll-speech | A session D-Bus service that turns audio into text on the device (Moonshine, Vosk), one model package per language | Needs a microphone and a model package, no modem | Keep | both | `atoll/debian/control`, `atoll/speech/` |
| atoll-location | GeoClue's settings (a position from the phone's own GPS alone; Wi-Fi positioning is one line, off) and `atoll-gnss-assist`, which gives a Qualcomm modem's GPS the satellites' orbits | A computer has no GPS, so the settings would leave GeoClue without a source. It keeps Debian's: Wi-Fi and the IP address, asked at BeaconDB | Not installed: the package is built for arm64 and armhf alone. Whether a computer may ask BeaconDB is a decision of its own | phone-only | `atoll/debian/control`, `atoll/location/` |
| atoll-phone | Settings for BlueZ, WirePlumber, logind and udisks: pairing always asks, obexd serves received files only, the phone's calls and an app's call go to a car or a headset, a Bluetooth microphone is not the default one, media, the ringtone and the alarm have a volume each, no plain V4L2 cameras, a closed cover does not suspend, the phone's own partitions are no drives, English folder names, dark by default | Without libcamera's plugin a computer would lose its webcam, NetworkManager its internet over Bluetooth, a laptop its suspend when closed | Not installed: the package is built for arm64 and armhf alone. An arm64 computer gets it as a recommendation of atoll-session | phone-only | `atoll/debian/control`, `atoll/phone/` |
| atoll-wakeup | The service behind `vibeos.Wakeup`: wakes the device from suspend for alarms and holds it awake for 30 s | Needs a real-time clock that can wake the device; without one the timer only fires while it is awake | Keep | both | `atoll/debian/control`, `atoll/wakeup/` |
| atoll-apps | GNOME's apps in place of VibeOS's, plus Firefox ESR with postmarketOS's mobile configuration | The apps themselves are fine anywhere. `firefox-esr-mobile-config` turns Firefox into a phone UI, which a desktop may not want | Different default: plain firefox-esr on desktops | both | `atoll/debian/control`, `atoll/session/apps` |
| atoll-flatpak-defaults | Flathub and FlatPark as remotes; GNOME Software for Flatpaks only (conflicts with the apt plugin) | Remotes are fine anywhere. The conflict means GNOME Software shows no single apt updates; its entry for the system (`atoll-updates`) takes that role | Decide: on a desktop, keep the apt plugin or keep this package | both | `atoll/debian/control`, `atoll/debian/atoll-flatpak-defaults.postinst` |
| atoll-branding, atoll-os-release | The logo, the Plymouth theme, `ID=atoll` by a dpkg diversion of os-release | Cosmetic; the diversion survives base-files upgrades | Keep | both | `atoll/debian/control` |
| atoll-archive-keyring | The apt source for Atoll's packages | Fine anywhere | Keep | both | `atoll/debian/control`, `atoll/archive/atoll.sources` |
| Atoll's apt pins | Pin 1002 puts Atoll's patched builds of gjs, libcamera, ModemManager and NetworkManager over Debian's, on any system with the archive | gjs' fix (a deadlock that freezes GNOME Shell) is good anywhere. The other sets are built for the 6T's kernel and libcamera; on a desktop it would replace Debian's packages for nothing | Different default: on desktops pin gjs alone | phone-only | `atoll/archive/atoll-builds.pref`, `atoll/patched-packages/sets.list` |
| Patched packages | Atoll's builds of gjs, libcamera, ModemManager and NetworkManager | gjs: a deadlock of GNOME Shell on any device. The others: patched for the 6T's hardware needs | On desktops gjs alone | phone-only | `atoll/patched-packages/` |
| atoll-mobile-shell | GNOME Shell Mobile and mutter-mobile in /opt/gnome-mobile, with ten mutter patches | The shell adapts by size class, but the patch subjects (a phone's logical size, orientation, the camera cutout) target phone displays. Their effect on a multi-monitor desktop is unread | Test before use | unclear | `atoll/mobile-shell/README.md`, `atoll/mobile-shell/patches/mutter/series` |
| Session drop-ins for VibeOS | Skip vibeos-clock-alarms and Vibe's autostart in the atoll session | A condition on the session name; a hidden autostart entry in the atoll session's first config dir; no-op where the VibeOS packages are absent | Keep | both | `atoll/session/50-atoll.conf`, `atoll/session/atoll-autostart/vibeos.Agent-login.desktop` |
| Alarm migration | Copies VibeOS Clock's alarms into GNOME Clocks once per user | Exits early without alarms.ini or the GNOME Clocks schema | Keep | both | `atoll/session/atoll-migrate-alarms`, `atoll/session/atoll-migrate-alarms.service` |
| App replacement | GNOME apps replace VibeOS apps of the same roles, with MIME defaults, in the atoll session's data dirs | Pure desktop-file work, no hardware | Keep | both | `atoll/session/apps`, `atoll/session/atoll-hide-replaced-apps`, `atoll/session/atoll-data-dirs.sh` |
| Back camera filter | Hides the 6T's second back camera from PipeWire | Matched by the sensor's devicetree path; no-op on other devices | No-op | phone-only | `atoll/session/61-atoll-one-back-camera.conf` |
| Volume slider and keys | On a phone's loudspeaker they change the media volume, and the ringtone's or the alarm's while it sounds | Nothing: without atoll-phone's sinks the slider, the keys and the list of outputs are the shell's own | Keep | both | `atoll/shell-atoll/rolevolumes.js` |
| Sound outputs | GNOME's list behind the volume slider's arrow, without the earpiece and with a Bluetooth headset once, under short names; the arrow is 48 px to a finger and hides during a call | GNOME's list as it is does it for a pointer | Hide | phone-only | `atoll/shell-atoll/outputs.js` |
| Headset output | A Bluetooth or USB headset that connects, or headphones in a jack, take the sound output; the one from before comes back when they leave | A WirePlumber script; a USB dock with sound counts as well | Keep | both | `atoll/session/62-atoll-headset-output.conf`, `atoll/session/headset-output.lua` |
| Session switch helper | `atoll-try-session`: sets the automatic login's session and restarts GDM, as root, behind a polkit PIN prompt | Exists for automatic login | Hide the item and the launcher on desktops | phone-only | `atoll/session/atoll-try-session`, `atoll/session/org.atoll.session.switch.policy`, `atoll/session/org.atoll.SwitchToAtoll.desktop` |
| GDM's restart | GDM waits until the sessions of the GDM before it have ended; a session that ends while GDM runs comes back by GDM's timed login | A phone logs in by itself and is not to stop at the login screen. The timed login needs an automatic login and is left out on a desktop or laptop chassis | Keep the wait | both | `atoll/session/gdm.conf`, `atoll/session/atoll-wait-session-end`, `atoll/session/atoll-gdm-timed-login` |
| Shell watchdog | GNOME Shell tells systemd that its main loop runs; after 60 s without (15 s in a call) systemd ends it and with it the session, at most twice in ten minutes | A shell that hangs is as useless on a desktop. What is open is lost, as with any crash of the shell. A phone comes back locked; a desktop, which has no timed login, at GDM's login screen | Keep. Off with `GNOME_SHELL_WATCHDOG_SEC=0` in a drop-in, or `systemctl --user service-watchdogs no` for a debugger | both | `atoll/session/55-watchdog.conf`, `atoll/session/atoll-shell-watchdog` |
| logind's user record | Written again when it is behind after an automatic login; polkit reads it | Does nothing while the record is right | Keep | both | `atoll/session/atoll-logind-user-refresh`, `atoll/session/atoll-logind-user-refresh.service` |
| No cups-browsed | A drop-in keeps Debian's cups-browsed from running, unless `/etc/atoll/cups-browsed` is there: its queues came and went with every start and network, each with a notification | CUPS and GTK find IPP printers on the network themselves. A desktop that polls old CUPS servers (`BrowsePoll`) needs it back | Keep | both | `atoll/session/cups-browsed.conf` |
| Power key held | logind does not power off after 5 s, the shell opens the power menu | systemd's own default; only Mobian's `mobile-tweaks` says otherwise | Keep | both | `atoll/session/zz-atoll-power-key.conf` |
| Clock after RTC | Restores the clock after a late RTC (the 6T's rtc-pm8xxx) sets it back to 1970 | A phone driver bug; the script exits when the clock is not behind timesyncd's saved time | No-op on desktops | phone-only | `atoll/system/atoll-clock-after-rtc`, `atoll/system/atoll-clock-after-rtc.service`, `atoll/system/61-atoll-clock-after-rtc.rules` |
| SSC sensor tags | udev tags the 6T's accelerometer and proximity sensor for iio-sensor-proxy | Matches `oneplus,fajita` in the device tree | No-op | phone-only | `atoll/system/82-atoll-fajita-ssc.rules` |
| 6T call loudspeaker | Diverts alsa-ucm-conf's `OnePlus/fajita/VoiceCall.conf` and installs one with a Speaker device, so the speaker button in a call works | alsa-lib reads it only for the 6T's sound card | No-op: Debian's alsa-ucm-conf has no OnePlus files, the file goes unread | phone-only | `atoll/system/fajita-VoiceCall.conf` |
| Journal retention | Restores journald's default retention, undone by Mobian's one-week limit | The Mobian limit only hurts a phone whose RTC stamps boots 1970 | Keep | both | `atoll/system/zz-atoll-keep-earlier-boots.conf` |
| GNOME Clocks fork | Hands alarms to VibeOS's `vibeos.Wakeup`, which wakes a suspended phone; an autostart entry keeps it running | The service is atoll-wakeup. The autostart and inactivity exit are fine anywhere | Keep, after a check of vibeos.Wakeup on desktops | unclear | `atoll/clocks/README.md` |
| GNOME Calls fork | GNOME Calls as Atoll's dialer | A dialer needs a modem; the role is still `later` | Do not depend on it for desktops | phone-only | `atoll/calls/README.md` |
| GNOME Initial Setup fork | Existing-user mode with a stamp and a vendor password program, plus a mobile-network page | The mobile page shows only while ModemManager has a modem; existing-user mode is not enabled yet | Keep | both | `atoll/initial-setup/README.md` |
| GNOME Settings fork | The Users panel's password dialog sets a PIN through Atoll's helpers | Falls back to upstream behavior without the helpers | Keep | both | `atoll/settings/README.md` |
| GNOME Software fork | Software "next" with an entry for `atoll-updates`' system updates; Priel's menu sheet and pull to refresh on a phone | Fine anywhere | Keep | both | `atoll/software-next/README.md` |
| Simulator | The atoll session in a container, with a remote control and an MCP server | A development tool that runs on any computer | Keep | both | `atoll/sim/` |

## Session defaults

| Part | What it does | Why phone-only or fine on desktop | Desktop needs | Class | File |
| --- | --- | --- | --- | --- | --- |
| Session mode file | The `atoll` mode turns on shell@atoll and sets `lockedStartup: true` | `lockedStartup` pairs with automatic login: the session starts locked | Different default on desktops: an unlocked start after a real login | phone-only | `atoll/session/atoll.json` |
| Background override | GNOME's Adwaita wallpaper and lock-screen picture as the default again | Matches GNOME's own default; only undoes VibeOS's parallax set | Keep | both | `atoll/session/96_atoll-gnome-background.gschema.override` |
| Extension schemas | `suggest-rotation`, `word-suggestions`, `autocorrect` and `double-space-period`, all default true | The keys only matter where their parts run; the parts are no-ops on a mouse desktop | Keep | both | `atoll/schemas/org.gnome.shell.extensions.atoll.gschema.xml` |
| Session and desktop files | The atoll session GDM offers, and its target's dependencies | Fine anywhere | Keep | both | `atoll/session/atoll.desktop`, `atoll/session/atoll.session`, `atoll/session/atoll.session.conf` |
| Shell service drop-in | Runs the shell from /opt/gnome-mobile with its schema dir | The mobile shell build itself is listed above | Keep | both | `atoll/session/50-mobile.conf` |

## Image content

| Part | What it does | Why phone-only or fine on desktop | Desktop needs | Class | File |
| --- | --- | --- | --- | --- | --- |
| System image build | Builds the 6T's rootfs: swaps the mobile shell packages, picks the default session, writes the `first` screen-lock mark | arm64, fajita inputs, and the published-password design the first PIN depends on | A desktop installer would not write the mark, and chooses its own defaults | phone-only | `atoll/image/system.sh` |
| Extra system packages | Minimum versions of system packages the phone image needs over VibeOS's list (none at present) | The phone image | Not needed on desktops | phone-only | `atoll/image/system-packages.atoll` |
| Archive builds in the image | Atoll's builds of libcamera, ModemManager, NetworkManager and the apps, at the archive's versions | The 6T's camera, modem and calls | Not needed on desktops | phone-only | `atoll/image/archive-builds.atoll` |
| Device inputs and release | The 6T's kernel release, Nura build, command line, device zip and release assets | All fajita-specific | Not needed on desktops | phone-only | `atoll/image/fajita-pins.env`, `atoll/image/device-fetch.sh`, `atoll/image/device-zip.sh`, `atoll/image/make-kit.sh`, `atoll/image/release-assets.sh` |
| 6T install guide and notes | The flashing steps and the release notes for the 6T | fajita-specific | Not needed on desktops | phone-only | `atoll/image/INSTALL-fajita.txt`, `atoll/image/release-notes-fajita.md` |
| Image checks | `check-image.sh` reads the built rootfs and checks its packages, mark, remotes and session; `check-boot.sh` checks the boot image | The checks are file checks on any host, but they check the 6T image's content | Reusable for a desktop image after changes | both | `atoll/image/check-image.sh`, `atoll/image/check-boot.sh` |

## What a desktop needs to decide

Already a safe no-op on a mouse desktop, by conditions or missing hardware: the flashlight, the
rotation suggestion, the bootloader item, the first PIN, the word suggestions, the keyboard
overlap, the favourites reset, the camera filter, and the RTC and sensor fixes.

Needs a decision before a desktop release:

- The locked startup: the session locks at every start and hides its stage without a lock screen.
- The Switch Session item and `atoll-try-session`: they manage an automatic login that a desktop
  does not need.
- Automatic login itself: the design assumes it, but nothing in this tree sets it; the image build
  does.
- The apt pins: they put the 6T's patched libcamera, ModemManager and NetworkManager over Debian's.
- Firefox's mobile configuration and GNOME Software without the apt plugin.
- Everything marked `unclear`: the twelve imported shell parts, the mutter patch series, and
  VibeOS's `vibeos.Wakeup` behind the clocks fork.
