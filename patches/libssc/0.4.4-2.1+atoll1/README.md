# libssc 0.4.4-2.1+atoll1

Debian's libssc 0.4.4-2.1 and one patch. libssc talks to the sensor core of Qualcomm phones; iio-sensor-proxy uses it.

| Patch | What it does |
| --- | --- |
| `atoll-compass-accuracy.patch` | `SSCSensorCompass` has the property `accuracy`: how far the heading can be trusted, 0 (not at all) to 3, and -1 before the first measurement |

## Why

The sensor core sends an accuracy with every heading, and libssc threw it away. On a OnePlus 6T the compass is off by any
angle until the phone was moved in the shape of an eight, and an app could not tell. The property is set before the signal of
the same measurement. No symbol and no signal changes, so a program built before works on. iio-sensor-proxy hands it on
([3.9-1+vibeos4+atoll1](../../iio-sensor-proxy/3.9-1+vibeos4+atoll1/)); it looks for the property when it runs, so the two
packages need no version of each other.

The patch also mends libssc's own test program: it took a failed test for a passed one.

## Upstream

Not sent. Upstream (libssc, file by hand): the patch as it is; its text says what and why. The part for the test program is
fixed in newer versions already.

## Test

[`atoll/patched-packages/tests/libssc-accuracy.sh`](../../../atoll/patched-packages/tests/libssc-accuracy.sh) gives the compass
made-up reports, with gcc's address sanitizer; without the patch it has to find no accuracy. Where the kernel has QRTR it
also runs libssc's own tests against its made-up sensor core. GitHub's containers may have none and skip that part; on a computer
with it all seven passed (2026-12-30). Not yet tested on a phone.

## Licence

As the files changed: the library GPL-3.0-or-later by their headers (Debian's `debian/copyright` has AGPL-3+ for `src/`), the
rest AGPL-3+ or GPL-3.
