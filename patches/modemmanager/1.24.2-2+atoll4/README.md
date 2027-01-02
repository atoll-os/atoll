# ModemManager 1.24.2-2+atoll4

[1.24.2-2+atoll3](../1.24.2-2+atoll3/)'s 38 patches, byte for byte, and 4 for a modem on PCIe that is spoken to over QRTR:
the SDX55M of the Xiaomi Mi 10T Pro.

| Patch | What it does |
| --- | --- |
| `0039` | the plugin qcom-soc takes `mhi_net` data ports, not only those of `ipa` and `bam-dmux` |
| `0040` | binds the data port on such a modem without multiplexing too; without it the modem refuses the connection |
| `0041` | gives every connection a link of its own there: mobile data and IMS (calls over LTE) are up at once |
| `0042` | "disconnect everything", which NetworkManager asks for before sleep, leaves the connection `ims` alone. Without it no call comes in after the first sleep |

From [OmamobileApollo](https://github.com/Imdabossou/OmamobileApollo) v0.7.4, `packages/modemmanager` 0001, 0002, 0003 and
0006, unchanged; the first three are from [Clap404/pmos-xiaomi-apollo](https://github.com/Clap404/pmos-xiaomi-apollo).

Not taken: its 0004 and 0005, which are 0004 and 0012 here; 0007, as 0020 switches the same reports off in sleep; 0008, the
second SIM of a modem that runs both at once.

**0042 is for every modem**, also the OnePlus 6T's. 0039 to 0041 act on the driver `mhi_net` or on QRTR over PCIe only.

## Test

On one Mi 10T Pro, 2026-12-29, cross-built from this set (without the Vala file): one SIM of 1&1 registers with LTE and 5G,
mobile data and `ims` are up at once, two calls came in, one went out. No sleep was tried with it, and not the OnePlus 6T.

## Base, rebuild, licence

As +atoll2: GPL-2.0-or-later (the daemon), LGPL-2.1-or-later (libmm-glib).
