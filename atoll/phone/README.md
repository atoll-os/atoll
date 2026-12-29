# What a phone needs from BlueZ, PipeWire, WirePlumber, logind and udisks

`atoll-phone` is settings alone, no program runs. It is built for arm64 and armhf and not meant for computers.
`60-atoll-min-quantum.conf` is Atoll's own file.

| File | Without it |
| --- | --- |
| `60-atoll-min-quantum.conf` | One app that asks for short audio blocks leaves the 6T without sound until PipeWire is killed |
| `bluetooth.conf` | BlueZ answers the PIN question of an audio device itself, and pairs with no question on the phone |
| `obex.conf` | A paired car can read contacts and messages |
| `60-atoll-bluetooth.conf` | A car kit or headset does not show, answer or end the phone's calls; its microphone can become the default one |
| `63-atoll-call-routing.conf`, `call-routing.lua` | An app's call does not go to the car or the headset |
| `64-atoll-role-volumes.conf`, `role-volumes.lua` | The ringtone and the alarm have no volume of their own |
| `65-atoll-media-volume.conf`, `media-volume.lua` | The ringtone and the alarm are never louder than the media volume |
| `60-atoll-sound-roles.conf` | WirePlumber takes the ringtone of GNOME Calls for a notification |
| `60-atoll-no-v4l2.conf` | One video node that does not open can leave the phone without sound |
| `60-atoll-web-volume.conf` | A web page starts at the volume an earlier page left |
| `zz-atoll-lid.conf` | Closing a cover suspends a tablet |
| `72-atoll-venus-encoder.rules` | Phones with Qualcomm's Venus: on the OnePlus 6T an app that recorded video with the chip's encoder could stall the storage until the phone was switched off hard. The encoder is closed on all of them. A kernel with the fixes says so (`/sys/module/venus_enc/parameters/enc_safe`), and the encoder stays open there |
| `90-atoll-internal-storage.rules` | The phone's own partitions show up as drives in Files |
| `user-dirs.conf`, `user-dirs-gtk.conf` | Documents, Music and the others follow the language, and GNOME asks about renaming them |
| `96_atoll-cell-broadcast.gschema.override` | cellbroadcastd shows no warning of the mobile network until somebody switches it on |
| `org.freedesktop.cbd.desktop` | A warning of the mobile network says "Cell Broadcast Daemon" over it, and so does the list of apps in Settings |
| `96_atoll-feedbackd.gschema.override`, `cellbroadcast.oga` | The highest warnings are not heard in the Vibrate and Silent modes; no warning has a sound |
| `96_atoll-dark-style.gschema.override` | The style is light until somebody changes it |

## The ringtone's and the alarm's volume

WirePlumber's own role-based policy gives a stream with the role `Ringtone` or `Alarm` a loopback sink of its role
(`input.loopback.sink.role.ringtone`, `input.loopback.sink.role.alarm`). The sink has a volume, which WirePlumber keeps,
and plays on the output in use. To set one by hand: `pactl set-sink-volume input.loopback.sink.role.alarm 50%`.

- The volume of the output is the upper limit of both: on headphones and in a car that is the volume set there, on the
  phone's own loudspeaker it is 100 % (below).
- A call has no such sink: `call-routing.lua` alone says where an app's call plays, and WirePlumber's voice call profile
  where the modem's does.
- A list of outputs shows the two sinks. Choosing one there changes nothing.
- Debian builds feedbackd without its media roles, so `60-atoll-sound-roles.conf` gives the ringtone its role by the
  sound's name. A feedbackd theme that names a file has no such name, and its sound stays a notification.
- GNOME Clocks gives its sounds no role; that is for Atoll's fork (`atoll/clocks`).

- The alarm is never muted and never below 30 %, whoever sets it and whatever was stored (`role-volumes.lua`); the
  ringtone may be. 30 % is -31 dB on this scale, about the lowest an alarm can be set to on Android.
- The two highest levels of the mobile network's warnings have a third sink, `input.loopback.sink.role.emergency`, which
  is always at 100 %, whatever the alarm's volume is. Nobody can set it, and nothing has to be set back. The other levels
  are as loud as an alarm.
- On headphones, in a car and on other outputs the output's volume would still be the limit of such a warning. While one
  is heard the output has at least 40 %, and then what it had before, unless somebody changed it meanwhile
  (`media-volume.lua`). In a call it stays as it is. The loudspeaker does not play along.

`atoll/tests/role-volumes.sh` checks this against the real PipeWire, WirePlumber and feedbackd, `media-volume.sh` the
headphones.

## The media volume

On the phone's own loudspeaker media plays through a third sink, `input.loopback.sink.role.multimedia`. The media volume
is that sink's, and the loudspeaker under it is at 100 %, so the ringtone and the alarm do not depend on it. Atoll's shell
(`atoll/shell-atoll/rolevolumes.js`) puts its slider and the volume keys on it.

- The loudspeaker is at 100 % only while a shell that knows this runs, it is the output, no call is on, and nothing plays
  on it but through the sinks. Media has its volume before that, and the loudspeaker has its own again before anything
  plays on it directly. `media-volume.lua` says how.
  A phone's own equalizer before the loudspeaker (a smart filter of WirePlumber) is part of the loudspeaker.
- Headphones, a car and other outputs are as before: media plays on them directly, each with the volume it had.
- In a call the loudspeaker and the earpiece have the volumes WirePlumber keeps for them, and the keys change those.
- WirePlumber never stores the 100 %. Without the package, or with the rule switched off, the loudspeaker has the volume
  from before, after WirePlumber's next start.
- To switch it off, in a file of your own in `/etc/wireplumber/wireplumber.conf.d/`:
  `wireplumber.profiles = { main = { policy.atoll-media-volume = disabled } }`

`atoll/tests/media-volume.sh` checks the policy with a made-up sound card, `atoll/tests/role-volumes-shell.sh` the
slider and the keys in a headless GNOME Shell, with and without this package.

## Origin

The files for the calls, the cameras, web pages, Bluetooth, storage and folders come from VibeOS's session package; each says what was changed. Beside that package the settings say the same
twice, and `63-atoll-call-routing.conf` turns VibeOS's copy of the call routing off, so that one script acts on a call.

BlueZ, PipeWire and WirePlumber read them when they start: a change takes a restart of the phone.
