# ModemManager 1.24.2-2+atoll3

[1.24.2-2+atoll2](../1.24.2-2+atoll2/)'s 24 patches, byte for byte, and 14 of upstream's main branch: Cell Broadcast on
modems that speak QMI, such as the OnePlus 6T's. These are the warnings a network sends to every phone in an area
(DE-Alert in Germany). ModemManager 1.24 has the D-Bus interface `Modem.CellBroadcast`, but fills it over AT commands
only. cellbroadcastd (Debian) takes the warnings from there.

| Patch | Upstream commit | What it does |
| --- | --- | --- |
| `0025` | `9c5f5833` | the interface on a QMI modem |
| `0026` | `1ea564f5` | sets the channels the modem listens to |
| `0027` | `e25dd7db` | reads them |
| `0028` | `219e8eb1` | switches the reception on and takes the messages |
| `0029` to `0031` | `cdc6bf95`, `3559f606`, `0bd0cad7` | a message's language and coding |
| `0032`, `0033` | `0ccc3fbe`, `f17430b6` | channel 65535; an error while setting channels ends the call |
| `0034`, `0035` | `5a3b810b`, `857efa1f` | the D-Bus policy knows the interface's methods |
| `0036` | `ef757daa` | the codes for Czech and Danish |
| `0037` | `b59e0acb` | a text that does not convert as a whole is not lost |
| `0038` | `ee761d00` | CVE-2026-95622: a message in a coding ModemManager does not know no longer ends it |

0025 to 0028 are merge request
[!1325](https://gitlab.freedesktop.org/mobile-broadband/ModemManager/-/merge_requests/1325). Its author names the OnePlus
6 and 6T (SDM845) among the phones it was tried on, with messages of one part.

Left out: `95d65ecd`, "Export the lang property on DBus". It adds functions to libmm-glib, which Debian's symbols file
does not know, and cellbroadcastd 0.0.3 does not read the language.

## Test

The package was built for amd64. `modemmanager-loc.sh` (see +atoll2) covers 0023 and 0024. Nothing tests the new QMI
code here: it needs a modem, and a warning to receive. `atoll/tests/cellbroadcast.sh` begins at ModemManager's D-Bus
interface, with a stand-in for it. Not yet tried on a phone.

On a phone, `mmcli -m any --cell-broadcast-status` shows the channels once cellbroadcastd runs. A real test is the
warning day of the country; its test messages come at the highest level in Germany.

## Licence

As +atoll2: GPL-2.0-or-later (the daemon), LGPL-2.1-or-later (libmm-glib).
