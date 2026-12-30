# iio-sensor-proxy 3.9-1+vibeos4+atoll1

Debian's iio-sensor-proxy 3.9-1, the five patches of VibeOS's 3.9-1+vibeos4, and two of Atoll's.

| Patch | From | What it does |
| --- | --- | --- |
| `vibeos-sensors-found-while-calls-come-in.patch` | VibeOS, since [+vibeos1](../3.9-1+vibeos1/) | a claim waits for a sensor that is being opened, and everyone on the bus learns when a sensor turns up |
| `vibeos-ssc-light-smoothing.patch` | VibeOS, since +vibeos1 | the sensor core's light level is averaged over about 3 s |
| `vibeos-ssc-one-open-or-close-at-a-time.patch` | VibeOS, since +vibeos2 | a quick claim, release and claim no longer crashes the daemon or leaves it at 100 % CPU |
| `vibeos-proximity-decimal-near-level.patch` | VibeOS, since +vibeos3 | `PROXIMITY_NEAR_LEVEL` can be 0.5 |
| `vibeos-proximity-poll-interval.patch` | VibeOS, since +vibeos4 | `PROXIMITY_POLL_MS`, how often a polled proximity sensor is read |
| `atoll-compass-accuracy.patch` | Atoll | the property `CompassAccuracy` on `net.hadess.SensorProxy.Compass`: 0 (not at all) to 3, or -1 for unknown |
| `atoll-compass-accuracy-unknown-once-released.patch` | Atoll | it is unknown again once nobody has claimed the compass, so the next app does not take an old one for its own |

## Why a package of Atoll's own

An app has to know when the compass points anywhere, to ask for the movement that calibrates it. The way there is this
daemon: the sensor core is not open to apps. The phones have VibeOS's +vibeos4 from VibeOS's archive, so its patches stay; the
third keeps the daemon from a crash that a compass app causes. The version sorts after +vibeos4, so
`unattended-upgrades` takes it, and the pin in `atoll/archive/atoll-builds.pref` keeps a later +vibeosN away. A new one of
VibeOS's has to be looked at and its patches taken over by hand.

`CompassAccuracy` comes in the same signal as `CompassHeading`, also when it alone changes, and only to those that claimed the
compass. With a libssc without the property ([ours](../../libssc/0.4.4-2.1+atoll1/) has it), and with sensors of the kernel, it is
-1. The property is Atoll's: an app has to do without it elsewhere.

## Base

VibeOS's source package, from the archive's source index: `iio-sensor-proxy_3.9-1+vibeos4.dsc`, sha256
`a9b2a10fc44a3ddd41ea20e1971be32107a79d40fd38175d0bd67ded196a5e8a`. It is Debian's 3.9-1 with these five patches and its
changelog, nothing else (compared on 2026-12-30). `atoll/patched-packages/build.sh` starts from Debian's
`iio-sensor-proxy_3.9-1.dsc`, whose hash is in `sets.list`.

## Upstream

Not sent. Upstream (iio-sensor-proxy, file by hand): the two patches of Atoll's as one, after the one for libssc. The first applies
to 3.9 without VibeOS's.

## Test

[`atoll/patched-packages/tests/iio-compass.sh`](../../../atoll/patched-packages/tests/iio-compass.sh) runs the daemon with a stand-in
for libssc's compass, with and without the accuracy, and reads what apps on the bus are told. Debian's build has to have no such
property. Debian builds the drivers for the sensor core on arm64 only, so the test needs that build. On a computer with QRTR,
`tests/ssc-test.py` of the package passed too, with our libssc and its made-up sensor core (2026-12-30). Not yet tested on a phone.

## Licence

GPL-3, as `COPYING`; `tests/integration-test.py` is GPL-2.0-or-later.
