# What to take from VibeOS again

Status: survey, 2026-12-21. The owner decided the same day that Atoll's packages may take GPL-3.0-or-later code.
Done: 1 (`89f86b3b`; the part is gone since, as nothing read it: the keys are gnome-settings-daemon's alone), step one of 2 (`c1c71095`), 3 (`7594b42a`), 4 (`b3161b4b`), 6 (`c1c71095`), 7 (`358769d7`),
9 (`7594b42a`) and 11 (`chargesound`, `locksound`). Dropped: 8, see there. The order of the rest is a proposal.

VibeOS is open source again, so Atoll can take more and newer code from it. What stays as before:
GNOME Shell Mobile and GNOME's apps. VibeOS's look, and its apps that duplicate GNOME's, do not come.

## What was read

- **Atoll:** `origin/main` at `dffee718`. Its merge-base with VibeOS is `6f1972ca` (VibeOS 0.1.8+5).
- **VibeOS:** `pulpoff/vibeos` `main` at `772f20d3` (2026-12-21), 282 commits after `6f1972ca`, latest
  release `v0.2.5` (2026-12-18). Read only: nothing was built or run, no test of VibeOS's was tried.
- Every "upstream does X" below comes from its source, diffs or commit messages. Numbers in them
  (memory, error rates) are VibeOS's measurements, not ours.
- Not checked: whether any candidate's bug shows on Atoll's 6T. No phone was touched.

## Licences

### What VibeOS's files say now

From `LICENSING.md`, `LICENSE`, `debian/copyright` and the `COPYING` files at `772f20d3`:

| Part | Licence |
| --- | --- |
| Everything not named below | GPL-3.0-or-later |
| `libvibeos/`, `speech/`, `libspongy/` (the libraries for apps) | LGPL-2.1-or-later |
| `extension/` | GPL-2.0-or-later, as before |
| `devtools/vibeos-sdk/templates/` | 0BSD |
| `patches/` | the licence of the software each changes |
| Icons, sounds, data, voices by others | their own (Apache-2.0, CC-BY-4.0, CC0, OFL and others), file by file |

History: MIT until 2026-12-10; PolyForm Noncommercial 1.0.0 from 2026-12-10 to 2026-12-20; the table
above since commit `8425676d`. `LICENSING.md` says that everything in the tree, "including code first
published under the earlier licences", is under these licences. So what was written in the
noncommercial window may be taken now, under GPL-3.0-or-later (or the folder's licence).

Three limits:

- **Copy from `8425676d` or later.** An older commit or tag (`v0.1.9` to `v0.2.5`) still carries the
  noncommercial text in that snapshot.
- **The releases up to `v0.2.5` were built before the change**, and their copyright files say what
  applied then. `gnome-shell-extension-vibeos` was GPL-2.0-or-later throughout; the other packages
  were not. There is no release after `8425676d` yet (checked 2026-12-21).
- **The "VibeOS app exception" is gone.** It was an extra permission on top of PolyForm
  (2026-12-17 to 12-20) that let apps under any licence use the four libraries. `8425676d` deleted
  `LICENSE-EXCEPTION` and `COMMERCIAL.md`; the LGPL on the libraries does that job now.

`LICENSING.md` says the other contributors (Pascal Garber, catbomb) agreed to these licences. Not
checked: anything outside the repository that shows it.

### The LGPL parts

An app under any licence may link the libraries; changes to a library stay LGPL, and a user must be
able to replace it with their own build. A file copied out of `speech/` stays LGPL-2.1-or-later (the
LGPL also allows turning a copy into GPL). `debian/copyright` adds that `libvibeos-speech-1` as built
is on LGPL-3.0 terms, because an Apache-2.0 Russian front end is compiled in.

### GPL-3.0-or-later next to Atoll's GPL-2.0-or-later and MIT

This is the usual reading of the licence texts, not legal advice.

- **GPL-2.0-or-later with GPL-3.0-or-later:** allowed, through "or later". The combined program may
  only be passed on under GPL-3.0-or-later. The GPL-2 files keep their headers.
- **MIT with GPL-3.0-or-later:** allowed. The MIT files stay MIT, the combined program is GPL.
- **In Atoll:** one GPL-3 file imported by `shell@atoll` makes the extension as a whole
  GPL-3.0-or-later (inside GNOME Shell, which is GPL-2.0-or-later). The same holds for `atoll-speech`
  (MIT today) and for the GNOME forks (Settings, the shell).
- **Going upstream:** Atoll writes changes so that they can go to GNOME. A GPL-3 file in a
  GPL-2.0-or-later GNOME module would change that module's terms, and GNOME is unlikely to take it
  (not asked). For the forks, take ideas, `extension/` code (GPL-2+) or code whose whole copyright is
  Atoll's maintainer's.
- **`patches/`** are not affected: they carry the licence of what they change.

## One fact that shapes the "how"

Atoll's phone does not run the `extension/` in Atoll's tree. `atoll/image/fetch.sh` takes VibeOS's
0.1.8 release debs, and `atoll/archive/atoll-builds.pref` keeps newer VibeOS packages off the phone. So a
fix merged into the tree, or made by VibeOS since, does not reach the phone by itself.

Taking the newer release is not a small step either: `gnome-shell-extension-vibeos` depends on
`vibeos-launcher` and `vibeos-daemons` of its own version (`debian/control`), and 0.2.x adds apps
that replace GNOME's viewers. **Recommendation: do not merge the tree and do not move to newer
release packages. Copy single parts into `atoll/`.**

## Candidates, in the order proposed

Effort: S up to a day, M a few days, L more. "Phone" means the change needs the 6T to verify.

| # | Candidate | Effort | Risk | Phone |
| --- | --- | --- | --- | --- |
| 1 | Volume keys survive the extension's restart | S | low | yes |
| 2 | The imported shell modules become Atoll's, with their fixes | M | medium | yes |
| 3 | Alarms: the wake-up hold survives a resume | M | medium | yes |
| 4 | A window fitted over the keyboard keeps its tiled look | S | medium | yes |
| 5 | 6T image: Bluetooth, rotation and GPS from the first boot | M | medium | yes |
| 6 | Apps follow the keyboard's slide | S–M | low | yes |
| 7 | No rotation button on a phone lying flat | S | low | yes |
| 8 | Speech gives a model's memory back | S | low | yes |
| 9 | Portals restart after a shell crash | S | low | no |
| 10 | Parakeet for English dictation | M–L | medium | yes |
| 11 | Charger and lock sound switches | M | low | yes |
| 12 | Double press of the power key: the assistant listens | M | medium | yes |

### 1. Volume keys survive the extension's restart

- **For the person:** volume up and down keep working after the extension is disabled and enabled.
- **Upstream:** `extension/volumegrabs.js`, `extension/volume.js`, `71396b81`. It found that dconf
  merges queued writes, so gnome-settings-daemon hears of only one of the keys when they are written
  one by one.
- **Atoll today:** `shell-atoll/volumegrabs.js` `_regrab()` writes key by key, the way upstream did
  before that commit. Atoll's version was fixed on the 6T on 2026-12-21 (`5c151e96`); whether the
  merge problem hits it is **not checked**.
- **Take:** copy the delayed, one-write-per-round `destroy()` logic into our part, with a test
  against a real dconf that fails first. Not the rest of upstream's rewrite (it holds the keys for
  its own volume panel).
- **Licence:** GPL-2.0-or-later. No change to the extension.

### 2. The imported shell modules become Atoll's, with their fixes

- **For the person:** a tap on a page's focused field (a sign-in password box) brings the keyboard
  back (`c47dc89a`); a second keyring turn-off no longer leaves the other shell components undone
  (`29fd2834`). Atoll's own tree has the second fix (`0152212c`), but the phone does not.
- **Upstream:** `extension/oskfocus.js`, `componentsync.js`, and the other files in `PARTS`
  then (`displaychange`, `cutout`, `language`, `gc`, `mipmaps`, `framelog`, `sounds`, `keyhaptics`,
  `turns`, `keyboard/suggest.js` with its word lists). `cutout.js` changed only for VibeOS's "GNOME
  shade" theme.
- **Take:** copy the parts Atoll runs into `shell-atoll/`, a few per pull request, each with a test.
  This is ADR 0012 point 6 step 6: at the end `gnome-shell-extension-atoll` no longer depends on
  `gnome-shell-extension-vibeos`, and with it on `vibeos-launcher` and `vibeos-daemons`.
- **Licence:** GPL-2.0-or-later.
- **Carried:** `componentsync`, `oskfocus`, `keyboard/motion.js`, `keyboard/claims.js` (`c1c71095`),
  `gc` and `turns`, then `keyhaptics`, `mipmaps`, `framelog` and `keyboard/suggest.js` with its word
  lists. `gnome-shell-extension-atoll` imports nothing from `shell@vibeos` and does not depend on
  `gnome-shell-extension-vibeos` any more.
- **Dropped:** `cutout` (nothing of Atoll's read it), `displaychange` (a phone has no second
  display; on a computer GNOME's own place is right), `sounds` (the key click never sounded: it waits
  for VibeOS's volume panel), `language` (only VibeOS Settings sends its signal).

What still ties the image to `gnome-shell-extension-vibeos`, in the order to take it away:

1. `vibeos-session` depends on it, and `atoll/image/check-image.sh` wants `vibeos-session` in the image: "Switch
   Session…" offers VibeOS's session. Leaving that session out is a decision, not a code change; what the Atoll
   session uses of the package's (call routing, the login's drop-ins) has to move to `atoll-session` first.
2. `vibeos-daemons` stays without it: `vibeos-settings` depends on it. `atoll-wakeup` does not need it any more: it has
   a unit and a bus policy of its own, and a drop-in keeps `vibeos-wakeup.service` from running beside it.
3. `atoll/image/desktop.sh` builds a stand-in package for amd64, because the Atoll extension in the archive depends on
   it up to 0.1.31. The section goes with the first archive that has a newer one.
4. `atoll/sim/Containerfile.debian` installs it; whether the simulator's other packages bring all it needs is not
   checked.

Names of VibeOS's that `shell@atoll` still speaks, none of which needs the package:

| Name | Where | Until |
| --- | --- | --- |
| bus name `vibeos.Shell` (`KeyboardOverlap`, `KeyboardMotion`, `HandleKeyboard`) | `keyboardshell.js` | the apps that follow the keyboard ask another name |
| desktop file key `X-Vibeos-Keyboard` | `keyboardoverlays.js` | the same apps |
| permission table `vibeos-privacy` | `privacy.js` | `vibeos-sandbox`'s WirePlumber script, which reads it, is Atoll's |
| `sounds/vibeos/ui` of `vibeos-sounds` (Recommends) | `locksound.js` | Atoll has lock sounds of its own |
| session `vibeos` | `sessionswitch.js`, `workspaces.js` | the image has no VibeOS session |
| flag file `vibeos-frame-log` | `framelog.js`, `tests/shade-frames.sh` | nobody measures a phone with an older version |

### 3. Alarms: the wake-up hold survives a resume

- **For the person:** when an alarm or a calendar reminder wakes the phone, the phone stays up long
  enough to ring. logind refuses the inhibitor while it is still resuming, which is exactly when the
  timer fires.
- **Upstream:** `wakeup/` (`dec31b25`, with `wakeup/tests/test-wakeup-hold.c`).
- **Atoll today:** `atoll-clocks` and the calendar's reminders use `vibeos-wakeup` from the 0.1.8
  `vibeos-daemons`, which predates the fix.
- **Take:** copy `wakeup/` into `atoll/` as Atoll's package, replacing VibeOS's (ADR 0012 step 6.5
  asks for this anyway). Keep the bus name so that the callers do not change.
- **Licence:** GPL-3.0-or-later (the commit is the Atoll maintainer's; the file around it is not).
- **Risk:** replacing a service inside a `vibeos-daemons` package needs the package relations right.
  Whether the 6T has lost an alarm this way is **not checked**.

### 4. A window fitted over the keyboard keeps its tiled look

- **For the person:** opening the keyboard no longer turns a full-screen app into a floating window
  with rounded corners, and closing it restores exactly the state before.
- **Upstream:** `51d3f6a3`, a change to `patches/gnome-shell/0003`.
- **Atoll today:** `atoll-os/gnome-shell-mobile` carries 0003 as a commit, and that commit calls
  `window.unmaximize()` / `maximize()`, the form before the change.
- **Take:** carry the new form as a commit on `atoll-51`, then a new `atoll-mobile-shell`.
- **Licence:** the shell's (GPL-2.0-or-later).
- **Risk:** it needs `set_unmaximize_flags` in mutter-mobile 51.2, **not checked**.

### 5. 6T image: Bluetooth, rotation and GPS from the first boot

- **For the person:** on a freshly installed 6T, Bluetooth does not take minutes to appear
  (`c73c961e`), the screen rotates without files added by hand (`05a9616c`), and location works
  although the modem's assisted GPS is broken (`41eb685a`).
- **Upstream:** `image/nura/` (`data/bt-late`, `data/rotation`, `files/*gnss-share*`,
  `nura-to-vibeos`), with tests in `image/nura/test/`.
- **Atoll today:** `atoll/image/device-zip.sh` runs the tree's `image/nura/nura-to-vibeos`, which has
  none of the three. Atoll has its own udev rule for the SSC sensors, but no wait for the DSP.
- **Take:** as files and a step of `atoll/image`, not by editing `image/nura`. The three commits are
  the Atoll maintainer's own.
- **Licence:** own work. Parts that depend on upstream's converter code: GPL-3.0-or-later.
- **Risk:** image changes are slow to verify (a reinstall). Whether each problem still shows with
  Atoll's kernel is **not checked**.

### 6. Apps follow the keyboard's slide

- **For the person:** in an app that makes room itself (a chat's compose box with Priel), the box
  moves with the keyboard instead of jumping.
- **Upstream:** `extension/keyboard/motion.js` (`8f68bbce`), `keyboard/claims.js` and
  `HandleKeyboard` (`f46f811f`, `ca4d0bd3`).
- **Atoll today:** `keyboardshell.js` already imports `motion.js` when it is there; the 0.1.8 package
  does not have it.
- **Take:** copy both into `shell-atoll` and add `HandleKeyboard` to `keyboardshell.js`. Can be part
  of candidate 2.
- **Licence:** GPL-2.0-or-later, the Atoll maintainer's own commits.

### 7. No rotation button on a phone lying flat

- **For the person:** a phone on a table no longer offers to turn to the way it last stood.
- **Upstream:** `extension/rotation.js` `SensorWatch` reads `AccelerometerTilt` (`522d0f86`).
- **Atoll today:** `shell-atoll/rotationsuggestion.js` has its own watch and reads no tilt.
- **Take:** the same few lines in our watch, with a test.
- **Licence:** GPL-2.0-or-later.

### 8. Speech gives a model's memory back

Dropped: `atoll-speech` unloads its models only as it ends (a minute after the last recognition), and the process's
end gives all memory back. The code would matter only for a service that unloads and stays.

- **For the person:** more free memory after a change of dictation language or after an idle unload.
- **Upstream:** `speech/src/dictate-release.c` (`f34d7215`): 34 lines (`mallopt`, `malloc_trim`).
- **Atoll today:** `atoll-speech` unloads recognisers but neither call is in `atoll/speech/`.
- **Take:** copy the file. Measure `atoll-speech`'s memory on the 6T before and after.
- **Licence:** LGPL-2.1-or-later; the file keeps it, `atoll/debian/copyright` gets a stanza.

### 9. Portals restart after a shell crash

- **For the person:** after a shell crash, apps do not hang on their splash waiting for a portal.
- **Upstream:** `session/systemd-user/xdg-desktop-portal*.service.d/50-vibeos.conf` (`e8a228da`).
- **Take:** the three drop-ins as Atoll's files in `atoll-session`. Testable headless by killing the
  units.
- **Licence:** GPL-3.0-or-later (or written anew, they are ten lines of systemd settings each).

### 10. Parakeet for English dictation

- **For the person:** fewer wrong words in English dictation. Upstream measures 3.5 % word errors
  against 6.4 % for Moonshine tiny on LibriSpeech, at a 321 MB peak on a Galaxy S10e.
- **Upstream:** `speech/src/dictate-gigaam.c` (`f34d7215`, `705ba0a8`), the model package
  `vibe-stt-parakeet-english` (CC BY 4.0, says upstream). The same code brings Hebrew and Ukrainian.
- **Take:** copy the recogniser behind `atoll-speech`'s existing recogniser interface; build the
  model package in `atoll/speech-models` from the original source.
- **Licence:** LGPL-2.1-or-later for the code; the model's own.
- **Risk:** memory on the 6T; a new runtime use (ONNX Runtime) to package. Models' licences **not
  checked** at their source.

### 11. Charger and lock sound switches

- **For the person:** turn the plug and unplug sounds off; turn lock sounds on.
- **Upstream:** `extension/chargesound.js`, `locksound.js` (`585f48f2`), `apps/settings`
  `ns-sound.c`.
- **Take:** `chargesound.js` as a part (it keeps `.disabled` files for libcanberra); the switches as
  our own rows in the Settings fork, written for GNOME Settings, not copied from `ns-sound.c`.
- **Licence:** GPL-2.0-or-later for the part.

### 12. Double press of the power key: the assistant listens

- **For the person:** talk to the assistant without finding a button, also on the lock screen.
- **Upstream:** `extension/keylaunch.js` (`74a3e559`), Vibe's Vision help.
- **Take:** the idea, for Lotsman through `shell-atoll`'s power key hook. Vision help itself (a whole
  screen for blind users) is an idea worth its own issue in Lotsman.
- **Risk:** what an assistant may do on a locked phone needs a decision.

## Ideas noted, not ranked

- Touch selection of page text with handles (VibeOS's Browser, `ba0a36c9`): an idea for GNOME Web.
- Ext2/3/4 USB drives and SD cards mounting by themselves (`dcc48e2d`, `6547c8da`): two udev rules;
  the 6T has no card slot.
- The Phone's dictation in the search field (`aee2399c`): an idea for Calls and Contacts.
- [Settings port](../settings-port.md): VibeOS Settings' GPL-3 files may now come from current
  `main`; the upstream caveat above applies to the fork.

## Already in Atoll

- Mutter's close-window crash fix (patch 0009) and the overview gesture's layout (shell 0010).
- ModemManager's `+surya13` series, as `1.24.2-2+atoll1`.
- The journal keeping earlier boots (`atoll/system/zz-atoll-keep-earlier-boots.conf`).

## What we leave, and why

| Upstream | Why not |
| --- | --- |
| Gallery, Documents, Notes, Info, Podcasts, and the changes to VibeOS's Phone, Messages, Contacts, Calendar, Clock, Browser, Files, Terminal, Software apps | GNOME has apps for these (Loupe, Papers, Snapshot, Calls and others), or Atoll has chosen another |
| Themes, the split shade, charging animations, back gesture styles, volume panel, home screen and TV home | VibeOS's look; GNOME Mobile's UI stays |
| Car (`apps/car`, `car.js`), a game controller on a TV (`tvpad.js`) | Large and bound to VibeOS's shell and apps. A car's screen is an idea for later |
| OBD2, Getit | New apps in VibeOS's look, no need stated for Atoll |
| Vibe's changes (model picker, Android apps control, app building) | Lotsman is Atoll's assistant; ideas only |
| libvibeos, libspongy, libtonal and the SDK | Atoll builds on libadwaita and Priel |
| Voice masking, GigaAM for Hebrew and Ukrainian on their own | Voice masking needs Galaxy S10e hardware; the languages come with candidate 10 if wanted |
| Images and fixes for S10, S10e, S20 FE, Pad 5, Tab S5e, POCO; Waydroid in Doze | Other devices than Atoll's |
| Fixes to VibeOS's launcher, keyguard, lock-sound and VibeOS-session internals | Atoll does not run them |

## For the owner to decide

- **Decided 2026-12-21: yes.** May Atoll's own packages become GPL-3.0-or-later? Candidates 3, 8, 9 and 10 bring GPL-3 or LGPL
  files. ADR 0012 says "Atoll stays MIT"; files keep their own licence, but combined programs will
  not be MIT.
- **ADR 0007 and ADR 0012 (in werkstatt)** still say that VibeOS's code after `6f1972ca` may not be
  used. That reason is gone. "VibeOS is no longer its upstream" can stay: this plan copies parts and
  does not merge. Those files are not in this repository and are not changed here.
