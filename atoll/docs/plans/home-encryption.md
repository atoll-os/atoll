# Encrypting the personal data on the phones

State (2026-12-30): a proposal for [#317](https://github.com/atoll-os/atoll/issues/317). Nothing of it runs on a phone.
It covers the OnePlus 6T (SDM845) and the Xiaomi Mi 10T Pro (SM8250). Read in the sources and in kernel logs that were
there already. Tried: the conversion, on a file image in a virtual machine
([`atoll/tools/home-encryption`](../../tools/home-encryption)).

**In short:** fscrypt on the home folder, with Debian's `fscrypt` and `libpam-fscrypt` for the keys. After a restart the phone
stops at GDM's screen and asks once. Until then a small part of the phone runs there: calls, emergency calls, alarms, warnings.
A PIN alone does not protect against a copy of the storage; a passphrase asked once per restart does.

## What was checked first

| Claim | Found |
| --- | --- |
| The 6T's kernel has the options | Yes. The config of the released [`fajita-7.4.0-rc2-4`](https://github.com/atoll-os/linux-fajita/releases/tag/fajita-7.4.0-rc2-4) has `FS_ENCRYPTION`, `FS_ENCRYPTION_INLINE_CRYPT`, `BLK_INLINE_ENCRYPTION_FALLBACK`, `SCSI_UFS_CRYPTO`, `QCOM_INLINE_CRYPTO_ENGINE`, `DM_CRYPT` |
| The 6T's storage controller can encrypt | The device tree describes the engine (`ice` in `ufs_mem_hc`), and the 6T's logs say "ICE v3.1.75", "Supporting raw keys only". That fscrypt works through it is not tried |
| The Xiaomi's kernel has the options | Only the local build `7.2.0-atoll-apollon6`, not installed. The released `apollon-7.2.0-5` has none of them |
| On the Xiaomi the CPU does the work | Yes. Android's device tree has the engine at `1d90000`; ours, in 7.2 and in 7.4-rc2, does not. A [patch for SM8250](https://lkml.iu.edu/2603.1/03334.html) was on the kernel's list in March 2026 |
| The phones start by themselves and show the lock screen | Yes, GDM's `AutomaticLogin` and `lockedStartup`. ADR 0009 (werkstatt) already says that this ends with an encrypted home |
| #317: Phonewave's TrustZone part has nothing near our chips | Out of date. It has a QSEECOM way now, for SM8350 and SM6225. See "Binding the key to the phone" |

## 1. Which way

| | fscrypt + `pam_fscrypt` | Phonewave's service | systemd-homed | dm-crypt (LUKS) |
| --- | --- | --- | --- | --- |
| What it is | Google's tool over the kernel's fscrypt, unlocks at login through PAM | a root service with its own socket and key file, over the same kernel part | user accounts of its own, home as fscrypt folder or LUKS file | a partition or a file under the file system |
| Maturity | years in Debian, three releases since February 2025 | repository since October 2026, no release seen; used with its own shell, Denial | part of systemd; the fscrypt side got the newer key policy (v2) only [in 262](https://github.com/systemd/systemd/blob/v262/src/home/homework-fscrypt.c), and with v1 [Flatpak broke](https://github.com/systemd/systemd/issues/41865) | the oldest and best known |
| In Debian sid | [`fscrypt`, `libpam-fscrypt` 0.3.7-1](https://tracker.debian.org/pkg/fscrypt) | no | `systemd-homed` 263-1 | `cryptsetup` 2.8.9 |
| We maintain | conversion, screen, services before the PIN | the same, and a fork in Rust that handles keys | conversion of the account as well | a start screen in the initramfs, or a second partition |
| After a crash | ext4's journal, as today | the same | the same; LUKS file: two file systems over each other | the same, one layer more |
| UFS engine | yes, with `inlinecrypt` | yes, and its key policy (`IV_INO_LBLK_64`) is made for it | yes | not used: the CPU works |
| Before the PIN | the system runs | the system runs | the system runs | whole system: nothing runs, no call, no alarm |

**Recommended: `fscrypt` with `pam_fscrypt`.** It is packaged, reviewed, and has what we need: several secrets for one key
(a recovery passphrase), Argon2id, and a change of the password that wraps the key anew. GDM hands it the secret; no code of
ours touches a key. Phonewave stays the model for the rest: what else goes under the key, the order of the conversion,
its service files. Its licence (MIT) allows taking them.

What speaks against it: the tool cannot set `IV_INO_LBLK_64`, so every file has its own key, and the UFS engine
has few places for keys. Whether that costs anything on the 6T is measured in stage 1. If so, a patch to the tool, not a
service of our own. And `pam_fscrypt` needs its option `unlock_only`, see part 4.

## 2. What it protects against, and what not

| Somebody… | Protected? |
| --- | --- |
| finds or steals the phone switched off and reads the storage | only as well as the secret resists guessing, below |
| takes the phone while it is on and was unlocked once | by the lock screen alone. The key is in memory, as on Android |
| has the phone for an hour and gives it back | no. The bootloader is open and the system plain: a changed system can record the PIN |
| looks at the storage without the secret | file sizes, times, number of files, installed apps and the account stay visible ([kernel documentation](https://docs.kernel.org/filesystems/fscrypt.html#threat-model)) |
| runs a program as the user, or as root | no |
| takes the Xiaomi and opens the partition `shared` | no. It stays plain, because Android reads it too: camera pictures, videos, music, downloads |

### How long a secret lasts

Without a part of the phone in the key, somebody copies the storage and guesses elsewhere. Waiting times after wrong PINs do
not exist there. Assumptions: Argon2id with 128 MiB (the most `fscrypt` takes) and four passes; one RTX 4090. Hashcat's
developers measured [1703 guesses a second](https://github.com/hashcat/hashcat/blob/master/docs/releases_notes_v7.0.0.md)
at 64 MiB and three passes; by memory times passes that makes about 640 here (calculated, not measured). Times are for all
possibilities, on average half; with 100 cards a hundredth.

| Random secret | One card |
| --- | --- |
| 4 digits | 16 seconds |
| 6 digits | 26 minutes |
| 8 digits | 1.8 days |
| 10 digits | 6 months |
| 12 digits | 50 years |
| 4 words from a list of 7776 | 180 000 years |
| 5 words from a list of 7776 | 1.4 billion years |

A date or a pattern falls at once, whatever its length. Three things of ours would make guessing cheaper, and all three have to go:

- **`/etc/shadow` holds a hash of the same PIN, on the plain system.** Debian's yescrypt setting takes 16 MiB and about 0.01 s on
  the desk PC, the Argon2id above 0.47 s. With `rounds=8` in `atoll-set-own-password.pam` it is 128 MiB and 0.14 s.
- **`/var/lib/atoll/screen-lock/<user>` says how long the PIN is**, for the dots on the lock screen. Not before the first unlock.
- **Old copies.** The hash from before and the old `login.keyring` can remain in unused flash blocks after the conversion. So
  the conversion asks for a new secret, and does not take the old one.

### Binding the key to the phone

On Android the chip helps: it holds a part of the key and counts the wrong tries. What there is for us:

| Part | SDM845 | SM8250 |
| --- | --- | --- |
| QSEECOM, the way to Qualcomm's trusted programs | the kernel finds it ("version 0x1400000") and stops: "untested machine, skipping" | the same, 0x1402000. The [list of allowed machines](https://github.com/torvalds/linux/blob/master/drivers/firmware/qcom/qcom_scm.c) has laptops, no phone of ours; the only client in the kernel reads UEFI variables |
| A keymaster over QSEECOM | [Phonewave has one](https://github.com/denialwm/phonewave/tree/main/services/keymint/disk-keymint) for SM8350 and SM6225, with a driver mainline lacks. Nothing found for SDM845 | nothing found for SM8250 |
| RPMB, storage that cannot be set back | `CONFIG_RPMB` is off; it needs a trusted program that holds its key | the same |
| OP-TEE | the driver is built, but Qualcomm's own system is in its place | the same |
| Keys only the storage engine can read | no: needs engine 3.2 or newer, the 6T has 3.1.75 | engine not described yet |

So today **nothing usable binds the key to either phone**. Phonewave shows that it can be done on the same kind of chip. It is a
project of its own, and a mistake there can disturb the keys of an Android beside it. It can come later: the disk key stays, only
its wrapping changes.

**PIN or passphrase:** what is typed at power-on should be a passphrase of five random words, or at least 12 random digits.
The lock screen in daily use can have a short PIN, if that PIN is a secret of its own and its hash lies inside the encrypted home.
Today both are the account's password. Splitting them is stage 3; until then one secret does both.

## 3. Before the first unlock

Everything below runs in the user's session today. Without a session it is gone:

| | Today | Before the unlock |
| --- | --- | --- |
| Take a call | GNOME Calls' `calls-daemon.service`, a user unit; ModemManager itself is a system service | the same daemon in GDM's session; the number without a name, the history later |
| Emergency call | the button on the PIN pad starts `org.gnome.Calls` | GDM's dialog knows the signal, but has neither pad nor button: a branch in our gnome-shell-mobile |
| Alarm | GNOME Clocks, started at login, alarms in the home; `atoll-wakeup` stores nothing | the session writes the times of the next alarms (no names) to a plain file; a small ringer plays a sound of the system |
| Warnings of the network | `cellbroadcastd`, a user unit; `cellbroadcast.js` in our extension | the same unit in GDM's session, with that part of the extension. Such a warning is not repeated for a phone that missed it |
| SMS | the chosen app takes them off the modem and deletes them there | they wait in the modem. The screen may say "new messages", without text. How many fit is not measured |
| SIM PIN | asked in the session | must be asked first, or no call comes in |
| WLAN, mobile data, Bluetooth | connections in `/etc/NetworkManager`, pairings in `/var/lib/bluetooth` | closed. To test: whether calls over LTE work while NetworkManager has no connection |
| Reminders, mail, chat, contacts, SSH with a key from the home | home | not available |

**Solution: GDM's own session is the small session.** It runs as another user, has an empty home, is GNOME Shell Mobile
already, and ends when the real one starts. A second user "locked" would have the same work and a change of session more.
Services change hands at the unlock: during a call the unlock waits until it is over, else the call window goes with the session.

**Restarts at night.** Atoll does not restart by itself (`Automatic-Reboot "false"`); updates ask. A crash does it: the 6T's kernel
restarts 10 s after a panic. Then the phone waits at GDM, and what is in the table must work. ADR 0009 plans one automatic
login after an update, as Android's [Resume on Reboot](https://source.android.com/docs/core/ota/resume-on-reboot). Android has a
chip or a server for it. We would have to leave the key readable on the storage, so **this proposal drops it**.

**Empty battery.** While the phone is off nothing rings, as today. Charged and switched on again it waits at GDM. If it starts on
the charger by itself, alarms ring from there; that is to be tried on each phone.

## 4. Locking while the phone runs

- **The key stays in memory until the phone is off**, also in standby and behind the lock screen, as on Android after the first
  unlock. Taking it away would stop calls, alarms and sync, and the kernel cannot take it from files in use.
- **A session that crashes** comes back through GDM's timed login (`atoll-gdm-timed-login`). `pam_fscrypt` removes the key with the
  last session by default; with `unlock_only` it stays and that way back works. At power-on both logins must be off. A
  start of the timed login without the key has to end at GDM's screen: a check in its PAM file, to be tried.
- **Keyring:** GDM's `pam_gnome_keyring` opens it with the same secret. The password prompts after the automatic login (ADR
  0009) should go with that. With two secrets (stage 3) the keyring follows the passphrase.
- **Fingerprint:** never for the first unlock; it gives no secret from which a key could come. Afterwards as on any lock screen.
- **Riegel** keeps its codes in the keyring: closed until the first unlock, open afterwards. No change needed.
- **For a border or a search:** switch the phone off. "Restart" in the power menu has the same effect.

## 5. Phones already in use

fscrypt encrypts empty folders only, so the data is copied. [`convert.py`](../../tools/home-encryption/convert.py) shows the order,
which is Phonewave's:

1. The file system gets the feature `encrypt`. **There is no way back for this one** (`tune2fs` cannot clear it); it changes no file.
   To check before: that the bootloader's path, our initramfs and the recovery still take the partition.
2. Copy into `user.encrypting`, compare every file with the original, `syncfs`.
3. Exchange both names in one step (`renameat2`), `syncfs`. The original is now `user.plain`.
4. Restart, unlock, look around. Then "Delete the unencrypted copy", `syncfs`, `fstrim`.

The user's session must be over for steps 2 and 3, so this runs from GDM's side with a progress screen, on the charger.

**A power cut** at any moment leaves a whole home; the next start goes on from the names it finds. Tried with
[`crash-test.py`](../../tools/home-encryption/crash-test.py): QEMU records every write of a conversion (417 files of a made-up
home, about 40 MB), then builds the storage as it could be after a cut, with a random half of the writes since the last
flush missing. A new machine starts from it, compares everything and finishes the conversion.

| | Cuts | Lost something |
| --- | --- | --- |
| `convert.py`, three runs, cuts in all five states | 120 | 0 |
| a script that copies, deletes and renames without `syncfs` (`--naive`) | 40 | 11 |

It does not show: a phone's storage that breaks its own promises, a full disk in the middle, the PIN change, or programs that write
during the copy. The mark in every plain file was gone from the raw image after `fstrim`. Real flash may keep old blocks for
a while; nobody can promise that they are gone.

| | |
| --- | --- |
| Room | once more what the home uses, and 512 MB. If that is missing the conversion does not begin and says how much. In parts would save room, but a cut would leave two half homes |
| Way back | until step 4: exchange the names again; what was written since is in the encrypted one. Afterwards: the same conversion into a plain folder |
| Recovery key | a second secret for the same key, made by `fscrypt`, shown once to be written down, and asked for once as proof. Never saved on the phone |
| Secret forgotten | the recovery key opens the home and a new secret is set. Without it the data is lost; the phone can be set up anew. We cannot help, and the setup says so |
| Secret changed | wraps the key anew, copies nothing. `atoll-set-own-password` uses `pam_unix` alone today: it has to call `pam_fscrypt` and hand it the old secret. Account and key are two files; if the power goes between them GDM asks for the previous secret once. Needs a test like the one above |
| Backups | read files only while unlocked. `/.fscrypt` belongs to a copy of the whole system |

**What goes under the key besides the home**, as in Phonewave: `/etc/NetworkManager/system-connections`, `/var/lib/NetworkManager`,
`/var/lib/bluetooth`, `/var/log/journal`. We should add `/var/lib/systemd/coredump`. Their services start at the unlock or start
anew; the journal stays in memory until then, so **the log of a start that nobody unlocked is lost**.

## 6. What it costs

Not known. No number from the PC says anything about the phones, so there is none here.
[`measure.py`](../../tools/home-encryption/measure.py) compares a plain and an encrypted folder side by side, in a new folder that
it deletes at the end. By default it works in an image file, so the phone's file system stays as it is. That measures the CPU's
way, the worse one. Its file test ran in a virtual machine, the battery part only against a made-up gauge.

| On the 6T, as root | Length | Shows |
| --- | --- | --- |
| `measure.py /home/enc-test files` | about 1 minute | 256 MB, 2000 small files, 300 database commits; written and read |
| `measure.py /home/enc-test power` | about 1 minute | battery current and CPU at 40 MB/s, screen off, no cable |
| `measure.py /home/enc-test pin` | seconds | one Argon2id: the wait after the passphrase |

It needs 1.2 GB. Run it three times; differences below the scatter do not count. The storage engine is measured on the Xiaomi
first, with `--in-place`, once its device tree describes it. Worth a second look: more than 10 % on small files or commits,
or more than 1.5 s for the passphrase.

## 7. What the person sees

```
First start                     Settings > Privacy > Encryption      After switching on
+--------------------------+    +--------------------------+        +--------------------------+
| Protect your data        |    | Encryption            On |        |          07:42           |
|                          |    |                          |        |      Wednesday, 30       |
| (o) Passphrase           |    | Change passphrase      > |        |                          |
|     safe also if the     |    | New recovery key       > |        | Enter your passphrase    |
|     storage is copied    |    |                          |        | [______________________] |
| ( ) PIN                  |    | Unencrypted copy: 9 GB   |        |                          |
|     keeps finders out,   |    |   [Delete it]            |        | Calls, alarms and        |
|     not experts          |    |                          |        | warnings work already.   |
| ( ) Not now              |    | Pictures in the folder   |        |                          |
|                          |    | shared with Android are  |        | [Emergency]  [Recovery]  |
|        [Continue]        |    | not encrypted.           |        |                          |
+--------------------------+    +--------------------------+        +--------------------------+
```

On a new phone the home is nearly empty, so the conversion takes seconds and needs no restart. The recovery key comes right after,
with "Write this down", and the next page asks for two of its groups. On a phone in use the switch in Settings first says how
much room and which charger it needs, and that the phone cannot be used meanwhile. It is an offer, not a default, until stage 4.

## 8. Stages

Each stage is on the Xiaomi first. It goes to the 6T only when its row was fulfilled there for a week, and after a backup.

| Stage | Work | Checked on the Xiaomi |
| --- | --- | --- |
| **0. Measure** | kernel with the options on the Xiaomi; the SM8250 patch; `measure.py` on both | the phone starts, cameras and modem as before; numbers for part 6 |
| **1. Smallest useful: home encrypted, by hand** | package `atoll-encryption`: conversion as a command, PAM settings, automatic login off, PIN pad and passphrase in GDM's dialog, stronger yescrypt, recovery key. **Before the unlock nothing rings, and it says so** | test account with made-up data: convert, hard power-off in each of the steps, wrong and changed secret, recovery key, session crash. Then a copy of the storage: no known text in it |
| **2. The phone before the unlock** | calls, emergency button, warnings, alarm, SIM PIN in GDM's session | after a restart, not unlocked: a call in, an alarm, a text that arrives after the unlock, a test warning. Emergency: the screen only, never dial |
| **3. The rest, and two secrets** | networks, pairings, journal; a PIN of its own for the lock screen; page in Settings | WLAN and headset come back after the unlock without a question; the journal is whole after it |
| **4. For everybody** | first start offers it; conversion in Settings; image has `encrypt` | new installation and one converted from the release before |
| Later | the key bound to the chip | only on the Xiaomi, and only after its Android's keys are backed up or given up |

Effort: stage 1 touches a new package, PAM files and gnome-shell-mobile; stage 2 is the largest, because five services learn to live
in two sessions; 3 and 4 are mostly gnome-control-center and gnome-initial-setup. The rounds on the phone set the pace, not the
writing; there is no basis yet for a number of days. **The 6T waits for stage 2**: without it a
restart at night means no alarm and no call.

## Open decisions

1. **Does the phone stop at GDM after a restart, also after an update?** It ends decision 1 of ADR 0009 for encrypted phones, and
   its one automatic login after updates. *Recommended: yes.* Every other way leaves the key readable on the phone.
2. **Passphrase or PIN at power-on?** *Recommended: offer both, passphrase first, and say in one sentence what the PIN does not do.*
   A PIN of its own for the lock screen follows in stage 3.
3. **May the times of the next alarms lie outside the encryption?** Times only, no names. *Recommended: yes*, else no alarm rings after
   a restart at night.
4. **Networks, pairings and journal under the key too?** Then a restarted phone has no WLAN, no SSH over it, and no log until somebody
   unlocks it. *Recommended: yes, in stage 3, with a switch that leaves the journal out on test phones.*
