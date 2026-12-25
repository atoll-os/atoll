# Xiaomi Mi 10T Pro (`apollon`, arm64)

Early port, on mainline Linux 7.2. It was started from the phone's memory so far ("fastboot boot"); nothing was installed
on a phone yet, and the zip writes no boot partition.

`device-zip.py` makes the device zip and the boot image, `rootfs/` is what the phone adds to the system. There is no
Nura build for this phone, so unlike the OnePlus 6T's zip nothing is converted.

## What was measured

On one phone, 2026-12-25, with Atoll 0.2.0-preview1-rc3 from memory:

| Works | Found, not used yet | Off or not tried |
| --- | --- | --- |
| the session on the display (1080x2400), the GPU | touch: the driver loads its firmware, no finger was on it | charging: stays as the bootloader left it |
| speakers, bottom microphone | WLAN finds networks, Bluetooth devices; not connected | modem: starting it writes to its partitions |
| accelerometer, light sensor | the four cameras give raw pictures; no app shows them | real sleep: only the kernel's test levels |
| battery reading, hardware watchdog | | video decoder, vibration, NFC, fingerprint, infrared |

In an emulator the whole system with this zip's files went through its first start on 2026-12-25: the root grew, the packages
were set up, the phone restarted once, and the login screen's service ran.

The zip was installed in a virtual machine on 2026-12-25 with `image/nura/test/zip-test.sh`, the updater program of
LineageOS 24 for this phone and its recovery's tools, on an imitated disk with one slot: with `boot_target` `none`, `ask`
and `auto` into a partition, and with `ask` into an image file. It wrote what it should and left `efs`, `modem`, `persist`,
`metadata` and `boot` alone.

What is off is off in the device tree or in `rootfs/usr/lib/modprobe.d/atoll-apollon.conf`.

## Firmware

The zip holds none of Xiaomi's. At the first start `usr/lib/atoll-apollon/firmware` copies it from the phone's own
Android partitions and opens all of them read-only: DSPs and video codec, Bluetooth, GPU zap shader, speaker amplifiers,
touch controller, and the calibration of speakers and sensors. The touch firmware is inside the kernel of Android's boot
and recovery; MIUI 14 and LineageOS 24 have the same one. GPU and WLAN firmware comes from Debian's packages of
linux-firmware.

## The bootloader

- It takes a header v2 image. The kernel must be uncompressed and its first word a `nop`, else it stops
  (`boot_kernel()` in `device-zip.py`).
- It lays the overlay of Android's `dtbo` partition over the device tree. The one of LineageOS 24 fits.
- Not tried: a start from the `recovery` partition, which would leave Android in `boot`. By the public source of this
  bootloader (`LoadAndValidateDtboImg`; this phone's has the same messages) a v2 image without a dtbo of its own then
  starts with its device tree alone, with no overlay. Until a phone has shown that, the zip's `boot_target` is `none`.
- An image file inside Android's data (VibeOS's other way) does not work beside LineageOS 24: its `userdata` is f2fs and
  encrypted below the file system, so Linux cannot reach the file. Beside Android the system needs its own partition.
- LineageOS's kernel shows the log of the start before in `/sys/fs/pstore/console-ramoops-0`.

## Making and testing it

    make -C image/nura/initramfs
    python3 -I atoll/device/xiaomi-apollon/device-zip.py --kernel RELEASE --update-binary FILE --version V --out OUT
    python3 -I atoll/tests/apollon-device.py
    bash atoll/tests/apollon-boot.sh OUT/atoll-V-device-apollon-boot.img busybox-static_V_arm64.deb

## Origin

The kernel patches, the sound settings, the firmware script and several helpers come from
[OmamobileApollo](https://github.com/Imdabossou/OmamobileApollo) and [pmos-xiaomi-apollo](https://github.com/Clap404/pmos-xiaomi-apollo),
changed for Debian and this phone (`LICENSE.omamobile`, MIT).
