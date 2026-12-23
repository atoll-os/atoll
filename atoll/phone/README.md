# What a phone needs from BlueZ, WirePlumber, logind and udisks

`atoll-phone` is settings alone, no program runs. It is built for arm64 and armhf and not meant for computers.

| File | Without it |
| --- | --- |
| `bluetooth.conf` | BlueZ answers the PIN question of an audio device itself, and pairs with no question on the phone |
| `obex.conf` | A paired car can read contacts and messages |
| `60-atoll-bluetooth.conf` | A car kit or headset does not show, answer or end the phone's calls; its microphone can become the default one |
| `63-atoll-call-routing.conf`, `call-routing.lua` | An app's call does not go to the car or the headset |
| `60-atoll-no-v4l2.conf` | One video node that does not open can leave the phone without sound |
| `60-atoll-web-volume.conf` | A web page starts at the volume an earlier page left |
| `zz-atoll-lid.conf` | Closing a cover suspends a tablet |
| `90-atoll-internal-storage.rules` | The phone's own partitions show up as drives in Files |
| `user-dirs.conf`, `user-dirs-gtk.conf` | Documents, Music and the others follow the language, and GNOME asks about renaming them |
| `96_atoll-dark-style.gschema.override` | The style is light until somebody changes it |

The files come from VibeOS's session package; each says what was changed. Beside that package the settings say the same
twice, and `63-atoll-call-routing.conf` turns VibeOS's copy of the call routing off, so that one script acts on a call.

BlueZ and WirePlumber read them when they start: a change takes a restart of the phone.
