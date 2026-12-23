# ModemManager 1.24.2-2+atoll2

[1.24.2-2+surya13](../1.24.2-2+surya13/)'s 22 patches, byte for byte, and two more. Its README says what 0001 to 0022 do
and where they come from; Atoll's 1.24.2-2+atoll1 was built from that folder.

| Patch | What it does |
| --- | --- |
| `0023-shared-qmi-dont-lose-early-injection-indications.patch` | assistance data (XTRA): listens for the modem's result before each part is sent, not only once its answer is handled |
| `0024-shared-qmi-give-the-modem-the-time-before-assistance-data.patch` | assistance data: gives the modem the system's time first; without it the 6T's modem rejected the file |

## Why 0023

`atoll-gnss-assist` gives the modem the satellites' predicted orbits. On the OnePlus 6T with +atoll1 the file (47815
bytes) was downloaded, and the injection ended with "Failed to receive indication with the server update result".

A modem acknowledges each part twice: with a response to the request and with an indication that carries the result.
ModemManager 1.24.2 connects the indication's handler when it handles the response. libqmi gives an indication to the
handlers connected at that time, so one that comes before the response is lost, and ModemManager gives up 10 seconds
later with that message. Upstream has reports of it (issues
[#417](https://gitlab.freedesktop.org/mobile-broadband/ModemManager/-/issues/417) and
[#1128](https://gitlab.freedesktop.org/mobile-broadband/ModemManager/-/issues/1128)) and two merge requests:
[!1456](https://gitlab.freedesktop.org/mobile-broadband/ModemManager/-/merge_requests/1456), whose author names the
SDM845 and the OnePlus 6T, covers the "Inject Xtra Data" message;
[!1473](https://gitlab.freedesktop.org/mobile-broadband/ModemManager/-/merge_requests/1473), closed, covers "Inject
Predicted Orbits Data" too, which ModemManager tries first. 0023 does what !1473 does, for 1.24.2.

Measured on the 6T (2026-12-23): the modem does not know "Inject Predicted Orbits Data" (error 94), so ModemManager
uses "Inject Xtra Data". For the first part the modem's response reached ModemManager's socket, 0.06 ms later the
indication, and 1.1 ms after that ModemManager handled the response. It never handled the indication and gave up after
10 seconds, at every try. The same code as a program of its own, with the same libqmi, got its data through; why the
main loop's order differs there was not found out.

## Why 0024

The 6T's modem took every part of `xtra3grcej.bin`, the file it names itself, and answered the last one with "invalid
parameter"; the orbits stayed valid for 0 hours. After "Inject UTC Time" with the system's time it took the same file,
and the orbits were valid for 168 hours. In between it had also been given `xtra2.bin`, which it rejected but which
set the 168 hours, so the order "file alone, then time and file" has to be repeated after a restart of the phone.

Upstream's [!1418](https://gitlab.freedesktop.org/mobile-broadband/ModemManager/-/merge_requests/1418) gives the time
when the modem asks for it at the start of a GPS session. It also stores the last position on disk, which 0024 does
not.

## Test

[`atoll/patched-packages/tests/modemmanager-inject.sh`](../../../atoll/patched-packages/tests/modemmanager-inject.sh)
compiles ModemManager's injection code from the patched source against a stand-in modem that answers in different
orders, or not at all, and one that rejects the data without the time. Without 0023 the case "indication first" fails with
the message above, without 0024 the case "needs time" is rejected. The Patched packages workflow runs it after the build.

## Licence

As +surya13: GPL-2.0-or-later (the daemon), LGPL-2.1-or-later (libmm-glib).
