# Where a phone's position comes from

`atoll-location` has GeoClue's settings for a phone and a small service for its GPS. The Location switch in Settings and
in the quick settings is over all of it: while it is off, no app gets a position and nothing here fetches anything.

## The sources

`60-atoll-location.conf` leaves the phone's own GPS on and every other source off. Indoors there is often no position
then, and the first one outside can take minutes.

Wi-Fi positioning would answer indoors. It is off, because it sends the access points around the phone to BeaconDB. The
line `enable=` under `[wifi]` turns it on. To keep the package's file as it is, put this into
`/etc/geoclue/conf.d/95-local.conf` instead:

    [wifi]
    enable=true

GeoClue reads it at its next start.

## The satellites' orbits

A GPS that has been off for long has to read the satellites' orbits from their own signal, which needs minutes under open
sky. Qualcomm publishes them as a file (XTRA). `atoll-gnss-assist` starts with GeoClue and waits until an app uses the
location. If the file is older than a day, or the modem did not take it, and the network is not metered, it fetches it;
then it gives it to the modem once and ends. A file of up to seven days is given when no newer one can be had.

ModemManager gives the modem the phone's time along with the file, so `atoll-gnss-assist` first waits up to two minutes for
a synchronized clock. A clock that is before the file's date does not go to the modem.

ModemManager asks the modem only when it starts whether it takes such a file. If it says no for a modem with GPS,
`atoll-gnss-assist` waits for ModemManager's next start instead of ending.

Qualcomm's server (`path1` to `path3.xtracloud.net`) sees the phone's IP address and the name of the file. The request
carries nothing about the phone, its position or its SIM.

Off: `sudo systemctl mask atoll-gnss-assist.service`. What it did: `journalctl -u atoll-gnss-assist`.
