# ModemManager 1.24.2-2+atoll2

[1.24.2-2+surya13](../1.24.2-2+surya13/)'s 22 patches, byte for byte, and two more. Its README says what 0001 to 0022 do
and where they come from; Atoll's 1.24.2-2+atoll1 was built from that folder.

| Patch | What it does |
| --- | --- |
| `0023-shared-qmi-dont-lose-early-loc-indications.patch` | the modem's location service: listens for the modem's result before each request is sent, not only once its answer is handled |
| `0024-shared-qmi-give-the-modem-the-time-before-assistance-data.patch` | assistance data: gives the modem the system's time first; without it the 6T's modem rejected the file |

## Why 0023

`atoll-gnss-assist` gives the modem the satellites' predicted orbits. On the OnePlus 6T with +atoll1 the file (47815
bytes) was downloaded, and the injection ended with "Failed to receive indication with the server update result".

A modem acknowledges each part twice: with a response to the request and with an indication that carries the result.
ModemManager 1.24.2 connects the indication's handler when it handles the response. libqmi gives an indication to the
handlers connected at that time, so one that comes before is lost, and ModemManager gives up 10 seconds later with that
message. Upstream has reports of it (issues
[#417](https://gitlab.freedesktop.org/mobile-broadband/ModemManager/-/issues/417) and
[#1128](https://gitlab.freedesktop.org/mobile-broadband/ModemManager/-/issues/1128)) and two merge requests:
[!1456](https://gitlab.freedesktop.org/mobile-broadband/ModemManager/-/merge_requests/1456), whose author names the
SDM845 and the OnePlus 6T, covers the "Inject Xtra Data" message;
[!1473](https://gitlab.freedesktop.org/mobile-broadband/ModemManager/-/merge_requests/1473), closed, covers "Inject
Predicted Orbits Data" too, which ModemManager tries first.

Every other request of 1.24.2 to the location service that waits for an indication has the same order: which assistance
data the modem takes (asked once, when ModemManager starts), the SUPL server, the NMEA types and the operation mode,
each read and set. 0023 gives them all one helper that listens first. On the 6T ModemManager sometimes said after a start
that the modem takes no assistance data, with +atoll1 and an earlier +atoll2, and refused the file until its next start.
That this is the same fault is likely from the source, and not measured yet.

Measured on the 6T (2026-12-23): the modem does not know "Inject Predicted Orbits Data" (error 94), so ModemManager
uses "Inject Xtra Data". For the first part the modem's response reached ModemManager's socket, 0.06 ms later the
indication, and 1.1 ms after that ModemManager handled the response. It never handled the indication and gave up after
10 seconds, at every try. The same code as a program of its own, with the same libqmi, got its data through; why the
main loop's order differs there was not found out.

## Why 0024

Measured on the 6T right after a restart (2026-12-23), at the modem's location service: it took every part of a fresh
`xtra3grcej.bin`, the file it names itself, and answered the last one with "invalid parameter", twice. After "Inject UTC
Time" with the system's time it took the same file, and the orbits were valid for 168 hours from that day; before, the
modem had reported orbits of July 2024.

Upstream's [!1418](https://gitlab.freedesktop.org/mobile-broadband/ModemManager/-/merge_requests/1418) gives the time
when the modem asks for it at the start of a GPS session. It also stores the last position on disk, which 0024 does
not.

## Test

[`atoll/patched-packages/tests/modemmanager-loc.sh`](../../../atoll/patched-packages/tests/modemmanager-loc.sh) compiles
ModemManager's code for these requests from the patched source against a stand-in modem that answers in different orders,
or not at all, and one that rejects the assistance data without the time. Without 0023 the case "indication first" fails
for every request, without 0024 the case "needs time" is rejected. The Patched packages workflow runs it after the build.

## Licence

As +surya13: GPL-2.0-or-later (the daemon), LGPL-2.1-or-later (libmm-glib).
