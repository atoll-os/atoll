#!/bin/sh
# make-warning-sound.sh [OUT]: phone/cellbroadcast.oga, the sound of a warning from the mobile network. feedbackd's theme
# asks for a sound of this name, and no package of Debian's has one. Made here from nothing: three rising tones with
# overtones, which a phone's small loudspeaker plays loudest between 1 and 4 kHz, three times, and a rest. feedbackd
# plays it again until its time is over.
set -eu
out=${1:-$(cd "$(dirname "$0")" && pwd)/../phone/cellbroadcast.oga}
python3 -I -c '
import array, math, sys
RATE = 48000
a = array.array("h")
def tone(hz, s):
    n = int(RATE * s)
    for i in range(n):
        edge = min(1, i / 480, (n - i) / 480)
        t = 2 * math.pi * hz * i / RATE
        a.append(int(32767 * 0.9 * edge * (math.sin(t) + 0.6 * math.sin(2 * t) + 0.4 * math.sin(3 * t)) / 2))
for _ in range(3):
    for hz in (740, 988, 1318):
        tone(hz, 0.22)
    a.extend([0] * int(RATE * 0.12))
a.extend([0] * int(RATE * 0.5))
sys.stdout.buffer.write(a.tobytes())' |
	ffmpeg -v error -y -f s16le -ar 48000 -ac 1 -i - -c:a libvorbis -q:a 4 -map_metadata -1 -fflags +bitexact -flags:a +bitexact "$out"
