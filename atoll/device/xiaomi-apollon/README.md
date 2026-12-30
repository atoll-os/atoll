# Xiaomi Mi 10T Pro (`apollon`, arm64)

Early port, on mainline Linux 7.2. On one phone it is installed in a partition of its own beside LineageOS and starts from
`boot` or from `recovery`. The boot images were flashed by hand; the zip that writes `recovery` itself has only been
through the virtual machine.

`device-zip.py` makes the device zip and the boot image, `rootfs/` is what the phone adds to the system. There is no
Nura build for this phone, so unlike the OnePlus 6T's zip nothing is converted.

## What was measured

On one phone, 2026-12-26, installed with both zips, Atoll 0.1.40 from the archive, libcamera 0.8.0-4+atoll2:

| Works | Found, not used yet | Off or not tried |
| --- | --- | --- |
| first start, the restart after it, two more; no service failed | touch: the driver loads its firmware, nobody noted a finger yet | charging: stays as the bootloader left it; the phone only reads that it is on the cable and charging |
| the session on the display (1080x2400), the GPU | WLAN finds networks; not connected | modem (2026-12-29, one SIM of 1&1): calls both ways over LTE with the earpiece and the speaker, mute, a text, mobile data over IPv4. On 2026-12-30 a call woke the phone after 18 minutes of sleep and it rang 0.4 s later. With kernel `apollon-7.2.0-6`: a call in with the earpiece and the speaker, a text, and the SIM taken out and put in while the phone ran (connected 10 s after the modem saw it). Not tried: two SIMs, emergency calls |
| both speakers, bottom microphone, vibration (each heard by the microphone) | Bluetooth finds devices around it; not connected | battery use while asleep; sleep itself: once for 6 minutes, the power key woke it and USB came back |
| all four cameras through libcamera, 1280x960 at 30 frames a second, the ultra wide one at 60; PipeWire offers them; a photo of the front one with Atoll's camera app | NFC and infrared: the drivers are there, no tag and no receiver yet | fingerprint |
| camera light, video decoder (2026-12-25), battery reading, hardware watchdog | | |
| the notification light, for a notification that comes while the screen is off (2026-12-29) | the main camera's stabiliser: its program loads, no picture compared | |
| accelerometer, light sensor, compass, 21 seconds after the start, 3 after their service | | |
| the ear in a call: the screen goes dark within a second and comes back (2026-12-30, by ultrasound) | | |

**Sleep:** 6 hours 20 minutes without the cable took about 410 mAh, 1.3 % an hour (2026-12-28, kernel `apollon-7.2.0-4`).
The chip never reached its deepest state: `aosd`, `cxsd` and `ddr` in `/sys/kernel/debug/qcom_stats` stay at 0. With
`apollon-7.2.0-5` they do so too, but the audio DSP now sleeps while nothing plays. Three starts of 2026-12-29, one sleep of 40
seconds each, made no difference: with the clocks the bootloader left on, without them, and without its power domains and
regulators too. The phone runs well without all of these, so the command line no longer keeps them.

**Storage:** a start with the first build of `apollon-7.2.0-6` hung after a minute: changing the storage's clock and a command to
it waited for each other. `apollon-7.2.0-5` has the same fault and never showed it here. The released `-6` has mainline's fix
(2327df6d2a29): 209 bursts of reading in three runs, with the storage's own clock set every 20 ms, went through (2026-12-30).
It also has mainline's 389a0144c511: under load the chip's `cx` supply now goes to the level the storage asks for, 256
instead of 48, and back to 48 when it rests.

With the kernel `apollon-7.2.0-3` libcamera also gives all four cameras' full size at about 30 frames a second: 3000x2256,
5176x3880 (front), 2584x1944 and 4200x3120. Atoll's camera app takes photos of 5120x2880 (front), 2560x2048
(main) and 3840x2400 (ultra wide) since `51.0-2+atoll4`, and of 1080 lines before; `rootfs/` turns that on.
In the dark such a photo is darker.
`rootfs/` also tells which lens at the back is which: the app makes one camera of the three since `51.0-2+atoll5`
([atoll-os/snapshot#9](https://github.com/atoll-os/snapshot/pull/9)). Older ones ignore it.
Since libcamera 0.8.0-4+atoll3 the main and the macro camera have autofocus; how it was measured is in
[its README](../../../patches/libcamera/0.8.0-4+atoll3/README.md).
In those first tests only the front camera had something to look at; the three at the back lay on a table and saw their light.

The sensor DSP writes its registry anew at each start, as under Android. Debian's `hexagonrpcd` 0.4.0 refuses every
write, the DSP tries each of the 178 files ten times, and the sensors came 40 seconds after their service. `hexagonrpc.sh`
builds the version with VibeOS's patches ([patches/hexagonrpc](../../../patches/hexagonrpc/0.5.0-24-g40e5041/)), which the
zip carries; it writes into `/run`, so each start begins with the factory's values.

In an emulator the whole system with this zip's files went through its first start on 2026-12-25: the root grew, the packages
were set up, the phone restarted once, and the login screen's service ran.

The zip was installed in a virtual machine on 2026-12-25, and with the footer on 2026-12-26, with `image/nura/test/zip-test.sh`, the updater program of
LineageOS 24 for this phone and its recovery's tools, on an imitated disk with one slot: with `boot_target` `none`, `ask`
and `auto` into a partition, and with `ask` into an image file. It wrote what it should and left `efs`, `modem`, `persist`,
`metadata` and `boot` alone.

What is off is off in the device tree or in `rootfs/usr/lib/modprobe.d/atoll-apollon.conf`.

## Restart to Android

With Android's boot image in the `recovery` partition the power menu has "Restart to Android…". At each start
`usr/lib/atoll-apollon/android` reads that partition and writes `/etc/vibeos/android`; with a recovery there it removes
the file, and the item is gone. A plain restart, from Android too, starts Atoll.

## Folders shared with Android

An ext4 partition named `shared` holds folders both systems show as their own; its file `shared-folders` names them, one
per line: `pictures` (with the camera's), `videos`, `music`, `downloads`, `documents`. Without the partition nothing
happens. `usr/lib/atoll-apollon/shared-folders` mounts them here; Android needs a start file in its system that does the
same. Tried on 2026-12-26 with LineageOS 24: photos, new, changed, renamed and deleted files arrive on both sides.
Atoll's camera app puts its photos into the shared `Camera` too.

- The partition is not encrypted, Android's own data is. That is why `documents` is a choice and not the default.
- Make it with `mkfs.ext4 -O ^orphan_file,^metadata_csum_seed -E root_owner=1023:1023`: Android's kernel 4.19 cannot
  mount what mkfs switches on by itself.
- Files that lay in a folder before move into the shared one, and a file of the same name is kept beside. A folder taken
  out of the list keeps its files on the partition.
- Root mounts only onto real folders of the user below their home, before the user's first process runs, and only a
  partition of the disk the system runs from. Links on the partition are not followed.
- An update of Atoll does not touch the partition; the script belongs to the device's package.

## The camera hole

`usr/share/gmobile/display-panels/xiaomi,apollo.json` says where the front camera's hole is, in gmobile's format (the path
is LineageOS's); gmobile has not built this panel in. The top bar and the windows keep off it with the shell of
atoll-os/gnome-shell-mobile#58. It has two names: started from `boot`, the overlay of Android's `dtbo` gives the device
tree the compatible `qcom,kona-mtp` and no other of the phone's; from `recovery` it stays `xiaomi,apollo`.

## Firmware

The zip holds none of Xiaomi's. At the first start `usr/lib/atoll-apollon/firmware` copies it from the phone's own
Android partitions and opens all of them read-only: DSPs and video codec, Bluetooth, GPU zap shader, speaker amplifiers,
touch controller, the main camera's stabiliser, and the calibration of speakers and sensors. The touch firmware is inside the kernel of Android's boot
and recovery; MIUI 14 and LineageOS 24 have the same one. GPU and WLAN firmware comes from Debian's packages of
linux-firmware.

## The bootloader

- It takes a header v2 image. The kernel must be uncompressed and its first word a `nop`, else it stops
  (`boot_kernel()` in `device-zip.py`).
- It lays the overlay of Android's `dtbo` partition over the device tree. The one of LineageOS 24 fits.
- From the `recovery` partition it starts the same image, tried on 2026-12-26: Android keeps `boot`, and a restart to
  recovery (`systemctl reboot --reboot-argument=recovery`) starts Atoll. The image needs an
  AVB footer there, unsigned will do; without one the phone stops in fastboot. `avb_footer()` in `device-zip.py` writes it.
  No overlay is laid over the device tree then; display, GPU, touch, cameras, sound card, NFC and both DSPs came up all
  the same.
- A plain restart starts `boot` again, from Atoll too.
- The other way round works too, tried on 2026-12-26: Atoll in `boot`, LineageOS 24 in `recovery`, each with its own data.
  LineageOS's boot image needs the footer and the `dtbo` inside (`recovery_dtbo` of the header; its own recovery image has
  it): from `recovery` the bootloader does not look at the `dtbo` partition and stops with "Device Tree blob not found".
  Then there is no recovery left, so LineageOS cannot install its updates itself. From a computer it works, tried with
  the build of 2026-12-26 over the one of 2026-12-19: its zip in a recovery started from memory, which writes `boot`, `dtbo`
  and `recovery`, then Atoll's image back into `boot` and the new Android's into `recovery`. Data and shared folders stayed.
- "Restart to recovery" in Android leaves a note in `misc` that only a recovery takes away; after it every restart leads
  to `recovery`. The Android beside Atoll has to clear it after its start.
- Its own log is in the `logfs` partition (FAT, `UefiLog0.txt` is the newest): what it loaded, and why it refused.
- An image file inside Android's data (VibeOS's other way) does not work beside LineageOS 24: its `userdata` is f2fs and
  encrypted below the file system, so Linux cannot reach the file. Beside Android the system needs its own partition.
- LineageOS's kernel shows the log of the start before in `/sys/fs/pstore/console-ramoops-0`.

## Making and testing it

    make -C image/nura/initramfs
    sh atoll/device/xiaomi-apollon/fetch.sh IN
    python3 -I atoll/device/xiaomi-apollon/device-zip.py --kernel IN/kernel --hexagonrpc IN/hexagonrpc --update-binary IN/update-binary --version V --out OUT
    python3 -I atoll/tests/apollon-device.py
    bash atoll/tests/apollon-boot.sh OUT/atoll-V-device-apollon-boot.img busybox-static_V_arm64.deb

`fetch.sh` takes the kernel release that `pins.env` names. `.github/workflows/apollon-device.yml` does all of it for a pull
request that changes one of these files, and keeps zip and boot image as an artifact of the run.

## Origin

The kernel patches, the sound settings, the firmware script and several helpers come from
[OmamobileApollo](https://github.com/Imdabossou/OmamobileApollo) and [pmos-xiaomi-apollo](https://github.com/Clap404/pmos-xiaomi-apollo),
changed for Debian and this phone (`LICENSE.omamobile`, MIT).
