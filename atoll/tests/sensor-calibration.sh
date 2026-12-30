#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# atoll-sensor-calibration: hexagonrpcd gets this phone's factory calibration from the partition persist, and the device
# package's folder whenever anything about it is wrong; and the sensor core gets the chip's number (socinfo) where that
# folder does not have it; and the 6T's accelerometer and gyroscope the phone's axes, together with udev's matrix for
# iio-sensor-proxy. Against a real ext4 image; every number in it is made up.
# Needs mke2fs and debugfs (e2fsprogs) and python3, no root.
#
# sensor-calibration.sh [DIR|PKG.deb]  the files in DIR (system/ next to tests/ by default), or as the .deb installs them
set -eu

here=$(cd "$(dirname "$0")" && pwd)
PATH=$PATH:/usr/sbin:/sbin
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }

src=${1:-$here/../system}
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
mkdir "$t/root"
device='dev-disk-by\x2dpartlabel-persist.device'
case $src in
*.deb) dpkg-deb -x "$src" "$t/root" ;;
*)
	install -D -m 755 "$src/atoll-sensor-calibration" "$t/root/usr/libexec/atoll-sensor-calibration"
	install -D -m 644 "$src/atoll-sensor-calibration.service" "$t/root/usr/lib/systemd/system/atoll-sensor-calibration.service"
	install -D -m 644 "$src/hexagonrpcd-calibration.conf" "$t/root/usr/lib/systemd/system/hexagonrpcd.service.d/50-atoll.conf"
	install -D -m 644 "$src/atoll-sensor-axes.service" "$t/root/usr/lib/systemd/system/atoll-sensor-axes.service"
	install -D -m 644 "$src/99-atoll-fajita-sensor-axes.rules" "$t/root/usr/lib/udev/rules.d/99-atoll-fajita-sensor-axes.rules"
	install -D -m 644 "$src/persist-device.conf" "$t/root/usr/lib/systemd/system/$device.d/50-atoll.conf"
	;;
esac
helper=$t/root/usr/libexec/atoll-sensor-calibration
unit=$t/root/usr/lib/systemd/system/atoll-sensor-calibration.service
axes=$t/root/usr/lib/systemd/system/atoll-sensor-axes.service
rules=$t/root/usr/lib/udev/rules.d/99-atoll-fajita-sensor-axes.rules
dropin=$t/root/usr/lib/systemd/system/hexagonrpcd.service.d/50-atoll.conf

# entry NAME OWNER FIELD=VALUE...  a registry file as the sensor core writes it
entry() {
	n=$1 o=$2
	shift 2
	printf '{"%s":{"owner":"%s"' "$n" "$o"
	for f; do printf ',"%s":{"type":"flt","ver":"%s","data":"%s"}' "${f%%=*}" "$ver" "${f#*=}"; done
	printf '}}'
}
one='0_0=1.000000 0_1=0.000000 0_2=0.000000 1_0=0.000000 1_1=1.000000 1_2=0.000000 2_0=0.000000 2_1=0.000000 2_2=1.000000'
prox=tmd3702_platform.prox.pfac_cal
als=tmd3702_platform.als.afac_cal
acc=bmi160_0_platform.accel.fac_cal
ps=stk3x3x_0_platform.ps.fac_cal

# the device package's folder
fw=$t/device
reg=$fw/sensors/registry
mkdir -p "$reg" "$fw/dsp/sdsp" "$fw/sensors/config"
echo dsp >"$fw/dsp/sdsp/lib.so"
echo conf >"$fw/sensors/sns_reg.conf"
echo config >"$fw/sensors/config/a.json"
ver=0
entry $prox sns_tmd3702 poffsetl=0.000000 poffseth=0.000000 crosstalk=0.000000 >"$reg/$prox"
entry $als sns_tmd3702 lux_scale_1000=1000.000000 lux_bias=0.000000 >"$reg/$als"
entry $acc.bias sns_bmi160 x=0.000000 y=0.000000 z=0.000000 >"$reg/$acc.bias"
entry $acc.corr_mat sns_bmi160 $one >"$reg/$acc.corr_mat"
entry $ps sns_stk3x3x near_threshold=1600.000000 far_threshold=1500.000000 >"$reg/$ps"
echo '{"tmd3702_platform.config":{"owner":"sns_tmd3702"}}' >"$reg/tmd3702_platform.config"
echo '{"sns_gyro_cal_persist":{"owner":"NA"}}' >"$reg/sns_gyro_cal_persist"
touch -d '2020-01-02 03:04:05' "$reg"/*
state() { (cd "$fw" && find . -type f -exec sha256sum {} + | sort && find . -printf '%p %m %T@\n' | sort) | sha256sum; }
package=$(state)

# good: a phone whose persist has a sound calibration for all of them, in a folder of its own each time
turn=0
good() {
	turn=$((turn + 1))
	persist=$t/persist$turn
	p=$persist/sensors/registry/registry
	mkdir -p "$p"
	ver=1
	entry $prox sns_tmd3702 poffsetl=21.000000 poffseth=0.000000 crosstalk=64.000000 >"$p/$prox"
	entry $als sns_tmd3702 lux_scale_1000=1234.000000 lux_bias=0.000000 >"$p/$als"
	entry $acc.bias sns_bmi160 x=0.125000 y=-0.250000 z=0.375000 >"$p/$acc.bias"
	[ "${1-}" = no-matrix ] || entry $acc.corr_mat sns_bmi160 $one >"$p/$acc.corr_mat"
	entry $ps sns_stk3x3x near_threshold=900.000000 far_threshold=700.000000 >"$p/$ps"
	# never taken: the chip's wiring, and what the sensor core learns
	echo '{"tmd3702_platform.config":{"owner":"sns_tmd3702","bus_instance":9}}' >"$p/tmd3702_platform.config"
	echo '{"sns_gyro_cal_persist":{"owner":"NA","bias":7}}' >"$p/sns_gyro_cal_persist"
}
out=$t/run
# A to E are about the calibration alone: no chip number
soc0=$t/no-soc0
wait=0
tree=$t/no-device-tree
run() { # [DEVICE]
	img=${1-}
	if [ -z "$img" ]; then
		img=$persist.img
		truncate -s 8M "$img"
		mke2fs -q -t ext4 -d "$persist" "$img"
		chmod 444 "$img"
		before=$(sha256sum <"$img")
	fi
	rc=0
	"$helper" --fw-dir "$fw" --persist "$img" --out "$out" --soc0 "$soc0" --soc0-wait "$wait" --compatible "$tree" >"$t/log" 2>&1 || rc=$?
	if [ -z "${1-}" ] && [ "$before" != "$(sha256sum <"$img")" ]; then fail "$name: persist was written to"; fi
	[ "$package" = "$(state)" ] || fail "$name: the package's folder was changed"
	# no number of the phone in the journal
	if grep -Eq '21\.|64\.|1234|0\.125|900|999|99\.' "$t/log"; then fail "$name: a value in the log: $(cat "$t/log")"; fi
}
# what hexagonrpcd would read: the file FILE through "env", or the package's
seen() {
	dir=$fw
	[ ! -e "$out/env" ] || dir=$(sed -n 's/^hexagonrpcd_fw_dir=//p' "$out/env")
	cat "$dir/sensors/registry/$1"
}
is() { # FILE persist|package WHAT
	want=$reg/$1
	[ "$2" = package ] || want=$p/$1
	if [ "$(seen "$1")" = "$(cat "$want")" ]; then ok "$name: $3"; else fail "$name: $3: $(seen "$1")"; fi
}

name=A
good
run
is $prox persist "the proximity sensor has this phone's offset"
is $als persist "the light sensor its scale"
is $acc.bias persist "the accelerometer its bias"
is $ps persist "Sensortek's proximity sensor its thresholds"
is tmd3702_platform.config package "the chip's wiring is the package's"
is sns_gyro_cal_persist package "what the sensor core learns is the package's"
if [ "$(cat "$out/fw/dsp/sdsp/lib.so" "$out/fw/sensors/sns_reg.conf" "$out/fw/sensors/config/a.json" 2>&1)" = "$(printf 'dsp\nconf\nconfig')" ]; then
	ok "A: the rest of the folder is there"
else fail "A: the rest of the folder"; fi
if [ "$(ls "$out/fw/sensors/registry" 2>&1)" = "$(ls "$reg")" ]; then ok "A: the same files, none more"; else fail "A: other files"; fi
if [ "$(stat -L -c '%Y %a' "$out/fw/sensors/registry/$prox" 2>&1)" = "$(stat -c %Y "$reg/$prox") 644" ]; then
	ok "A: with the time of the package's, for everybody to read"
else fail "A: time or mode"; fi
if [ ! -e "$out/persist" ]; then ok "A: nothing left of persist"; else fail "A: files of persist left in $out"; fi

# bad WHAT FILE [KEPT]: persist has FILE as on standard input; it (or KEPT) stays the package's, the others are this phone's
bad() {
	good
	cat >"$p/$2"
	run
	is "${3:-$2}" package "$1"
	if [ "$2" = $als ]; then other=$prox; else other=$als; fi
	[ "$(seen $other)" = "$(cat "$p/$other")" ] || fail "$name: $1, but the others are not taken either"
}
name=B
ver=1
echo '{"tmd3702_platform.prox.pfac_cal":{"owner":"sns_tmd3702","poff' >"$t/in"
bad "a file cut off is not taken" $prox <"$t/in"
head -c 300 /dev/zero >"$t/in"
bad "nor one of zeros" $prox <"$t/in"
entry $prox sns_other poffsetl=21.000000 poffseth=0.000000 crosstalk=64.000000 >"$t/in"
bad "nor another driver's" $prox <"$t/in"
entry $als sns_tmd3702 poffsetl=21.000000 poffseth=0.000000 crosstalk=64.000000 >"$t/in"
bad "nor one with another name in it" $prox <"$t/in"
entry $prox sns_tmd3702 poffsetl=21.000000 poffseth=0.000000 >"$t/in"
bad "nor one with a field less" $prox <"$t/in"
entry $prox sns_tmd3702 poffsetl=21.000000 poffseth=0.000000 crosstalk=64.000000 more=1.000000 >"$t/in"
bad "nor one with a field more" $prox <"$t/in"
name=C
entry $prox sns_tmd3702 poffsetl=999.000000 poffseth=0.000000 crosstalk=64.000000 >"$t/in"
bad "an offset over 255 is not taken" $prox <"$t/in"
entry $prox sns_tmd3702 poffsetl=-21.000000 poffseth=0.000000 crosstalk=64.000000 >"$t/in"
bad "nor one below 0" $prox <"$t/in"
entry $prox sns_tmd3702 poffsetl=nan poffseth=0.000000 crosstalk=64.000000 >"$t/in"
bad "nor nan" $prox <"$t/in"
entry $prox sns_tmd3702 poffsetl=21.000000 poffseth=2.000000 crosstalk=64.000000 >"$t/in"
bad "nor a sign that is none" $prox <"$t/in"
entry $als sns_tmd3702 lux_scale_1000=0.000000 lux_bias=0.000000 >"$t/in"
bad "a light sensor's scale of 0 is not taken" $als <"$t/in"
entry $ps sns_stk3x3x near_threshold=700.000000 far_threshold=900.000000 >"$t/in"
bad "near below far is not taken" $ps <"$t/in"
entry $acc.bias sns_bmi160 x=99.000000 y=0.000000 z=0.000000 >"$t/in"
bad "a bias of ten times the earth's pull is not taken" $acc.bias <"$t/in"
name=D
entry $acc.corr_mat sns_bmi160 $(echo "$one" | sed 's/1_1=1.0/1_1=0.0/') >"$t/in"
bad "without its matrix no bias" $acc.corr_mat $acc.bias <"$t/in"
good no-matrix
run
is $acc.bias package "nor with the matrix missing"

name=E
good
run
[ -e "$out/env" ] || fail "E: no folder to begin with"
run "$t/no-such-partition"
if [ $rc = 0 ] && [ ! -e "$out/env" ] && [ ! -e "$out/fw" ]; then
	ok "E: without the partition the package's folder, also after a run that had one"
else fail "E: without the partition: rc $rc, $(ls "$out")"; fi
head -c 1M /dev/zero >"$t/empty.img"
run "$t/empty.img"
if [ $rc = 0 ] && [ ! -e "$out/env" ]; then ok "E: and with a partition that is no file system"; else fail "E: no file system: rc $rc"; fi
persist=$t/bare
mkdir -p "$persist/other"
run
if [ $rc = 0 ] && [ ! -e "$out/env" ]; then ok "E: and with one without a registry"; else fail "E: no registry: rc $rc"; fi
good
for f in $prox $als $acc.bias $acc.corr_mat $ps; do cat "$reg/$f" >"$p/$f"; done
run
if [ $rc = 0 ] && [ ! -e "$out/env" ]; then ok "E: and when they are the same"; else fail "E: a folder for nothing"; fi
if "$helper" --fw-dir "" --persist "$persist.img" --out "$out" --soc0 "$soc0" --compatible "$tree" >/dev/null && [ ! -e "$out/env" ]; then
	ok "E: and where no device package names a folder"
else fail "E: no device package"; fi

name=F
soc0=$t/soc0
mkdir "$soc0"
echo 321 >"$soc0/soc_id"
number() { cat "$(sed -n 's/^hexagonrpcd_fw_dir=//p' "$out/env" 2>/dev/null)/socinfo/soc_id" 2>/dev/null || echo none; }
good
run
is $prox persist "with a calibration"
if [ "$(number)" = 321 ]; then ok "F: and the chip's number"; else fail "F: the chip's number: $(number)"; fi
if [ "$(ls "$out/fw/sensors/registry")" = "$(ls "$reg")" ] && [ "$(cat "$out/fw/sensors/config/a.json")" = config ]; then
	ok "F: the rest is the package's"
else fail "F: the rest"; fi
run "$t/no-such-partition"
if [ $rc = 0 ] && [ "$(number)" = 321 ]; then ok "F: the number also without the partition"; else fail "F: no partition: rc $rc, $(number)"; fi
is $prox package "then with the package's calibration"
run "$t/empty.img"
if [ "$(number)" = 321 ]; then ok "F: and with a partition that is no file system"; else fail "F: no file system: $(number)"; fi
# a device package that brings its own
mkdir "$fw/socinfo"
echo 339 >"$fw/socinfo/soc_id"
package=$(state)
run "$t/no-such-partition"
if [ $rc = 0 ] && [ ! -e "$out/env" ]; then ok "F: a package with a socinfo of its own keeps its folder"; else fail "F: own socinfo: $(number)"; fi
good
run
if [ "$(number)" = 339 ]; then ok "F: and its number beside a calibration"; else fail "F: own number: $(number)"; fi
rm -r "${fw:?}/socinfo"
mv "$fw/sensors/config" "$t/config"
package=$(state)
run "$t/no-such-partition"
if [ $rc = 0 ] && [ ! -e "$out/env" ]; then ok "F: without config files nobody needs it"; else fail "F: no config files: $(number)"; fi
mv "$t/config" "$fw/sensors/config"
package=$(state)
for n in '' 0 none; do
	echo "$n" >"$soc0/soc_id"
	run "$t/no-such-partition"
	if [ $rc = 0 ] && [ ! -e "$out/env" ]; then ok "F: '$n' is no number"; else fail "F: '$n': rc $rc, $(number)"; fi
done
# the kernel's driver comes late
rm "$soc0/soc_id"
wait=5
(sleep 1 && echo 321 >"$t/soc_id" && mv "$t/soc_id" "$soc0/soc_id") &
run "$t/no-such-partition"
if [ "$(number)" = 321 ]; then ok "F: waited for the number"; else fail "F: a late number: $(number), $(cat "$t/log")"; fi

name=H
soc0=$t/no-soc0
wait=0
tree=$t/compatible
config=$fw/sensors/config/sdm845_lsm6ds3c_0.json
# axes X Y Z: the config file as the device's package has it, line breaks and all, with these axes and others beside them
axes() {
	cat >"$config" <<-EOF
		{
		  "config":{ "soc_id": ["321"] },
		  "lsm6ds3c_0_platform":{
		    "owner": "lsm6ds3c",
		    ".config":{ "owner": "lsm6ds3c",
		      "bus_type":{ "type": "int", "ver": "0",
		        "data": "1"
		      }
		    },
		    ".orient":{
		      "owner": "lsm6ds3c",
		      "x":{ "type": "str", "ver": "0",
		        "data": "$1"
		      },
		      "y":{ "type": "str", "ver": "0",
		        "data": "$2"
		      },
		      "z":{ "type": "str", "ver": "0",
		        "data": "$3"
		      }
		    },
		    ".accel":{ ".fac_cal":{ ".bias":{
		      "x":{ "type": "flt", "ver": "0", "data": "0.0" }, "z":{ "type": "flt", "ver": "0", "data": "0.0" }
		    } } },
		    ".other":{ "x":{ "type": "str", "ver": "0", "data": "+y" } }
		  }
		}
	EOF
	touch -d '2020-01-02 03:04:05' "$config"
	package=$(state)
}
left() { # WHAT: neither the axes nor the matrix
	run "$t/no-such-partition"
	if [ $rc = 0 ] && [ ! -e "$out/axes" ] && [ ! -e "$out/env" ]; then ok "H: $1"; else fail "H: $1: rc $rc, $(ls "$out")"; fi
}
axes +y -x +z
printf 'oneplus,fajita\0qcom,sdm845\0' >"$tree"
run "$t/no-such-partition"
mine=$out/fw/sensors/config/sdm845_lsm6ds3c_0.json
if [ $rc = 0 ] && [ -e "$out/axes" ] && [ -e "$out/env" ]; then ok "H: the 6T's axes are turned, and udev is told"; else fail "H: rc $rc, $(cat "$t/log")"; fi
if [ "$(diff "$config" "$mine" | grep '^[<>]' | tr -d ' \t\n')" = '<"data":"+y">"data":"-y"<"data":"+z">"data":"-z"' ]; then
	ok "H: x and z of the accelerometer's and gyroscope's chip, and no other byte"
else fail "H: $(diff "$config" "$mine")"; fi
if [ "$(stat -c '%Y %a' "$mine")" = "$(stat -c %Y "$config") 644" ] && [ "$(cat "$out/fw/sensors/config/a.json")" = config ]; then
	ok "H: with the time of the package's, beside the other files"
else fail "H: time, mode or the other files"; fi
good
run
is $prox persist "with a calibration"
[ -e "$out/axes" ] && [ "$(cat "$mine")" != "$(cat "$config")" ] || fail "H: with a calibration, but without the axes"
# the screen: what iio-sensor-proxy gets of the chip has to be the same before and after; and by the new axes it is what
# it wants of x right, y top edge, z out of the screen: -x, -y, z
if python3 -I - "$config" "$mine" "$rules" <<-'EOF'; then
	import json, re, sys
	def phone(file):        # rows: the phone's x, y, z; columns: the chip's
	    orient = json.load(open(file))['lsm6ds3c_0_platform']['.orient']
	    m = [[0] * 3 for _ in range(3)]
	    for i, axis in enumerate('xyz'):
	        sign, to = orient[axis]['data']
	        m['xyz'.index(to)][i] = 1 if sign == '+' else -1
	    return m
	def times(a, b):
	    return [[sum(a[i][k] * b[k][j] for k in range(3)) for j in range(3)] for i in range(3)]
	package = [[-1, 0, 0], [0, 1, 0], [0, 0, -1]]           # of the device's package, for its axes
	new = re.search(r'ENV\{ACCEL_MOUNT_MATRIX\}="([^"]*)"', open(sys.argv[3]).read())[1]
	new = [[int(n) for n in row.split(',')] for row in new.split(';')]
	assert new == [[-1, 0, 0], [0, -1, 0], [0, 0, 1]], new
	assert times(package, phone(sys.argv[1])) == times(new, phone(sys.argv[2])), 'the screen would turn another way'
EOF
	ok "H: with udev's matrix the screen turns as before"
else fail "H: axes and matrix do not belong together"; fi
printf 'oneplus,enchilada\0qcom,sdm845\0' >"$tree"
left "not on the OnePlus 6, also after a run that did"
rm "$tree"
left "nor without a device tree"
printf 'oneplus,fajita\0qcom,sdm845\0' >"$tree"
axes -y -x -z
left "nor where the package has them right"
axes +x +y +z
left "nor with axes nobody has measured"
axes +y -x '+z" , "'
left "nor with a file that is cut or odd"
rm "$config"
package=$(state)
left "nor without the file"

name=I
axes +y -x +z
gyro=sns_gyro_cal_persist_s0
mag=sns_mag_fusion
one=$(echo "$one" | sed 's/\([0-9]\)_\([0-9]\)=/cm_\1\2=/g')
# whole NAME FIELD=TYPE:VALUE...  an entry whose fields are not all numbers with a point
whole() {
	printf '{"%s":{"owner":"NA"' "$1"
	shift
	for f; do v=${f#*=}; printf ',"%s":{"type":"%s","ver":"%s","data":"%s"}' "${f%%=*}" "${v%%:*}" "$ver" "${v#*:}"; done
	printf '}}'
}
groups='bias=grp: scale_factor=grp: compensation_matrix=grp:'
# the package has another phone's gyroscope, and nothing of the magnetometer
ver=7
whole $gyro timestamp=int:2147483647 accuracy=int:3 $groups >"$reg/$gyro"
entry $gyro.bias NA bias_0=0.010000 bias_1=0.010000 bias_2=0.010000 >"$reg/$gyro.bias"
entry $gyro.scale_factor NA sf_0=0.000000 sf_1=0.000000 sf_2=0.000000 >"$reg/$gyro.scale_factor"
entry $gyro.compensation_matrix NA $one >"$reg/$gyro.compensation_matrix"
touch -d '2020-01-02 03:04:05' "$reg" "$reg"/*
package=$(state)
learned() {
	good
	ver=5
	whole $gyro timestamp=int:99999999999999 accuracy=int:2 $groups >"$p/$gyro"
	entry $gyro.bias NA bias_0=-0.021000 bias_1=0.031000 bias_2=0.000000 >"$p/$gyro.bias"
	entry $gyro.scale_factor NA sf_0=0.000000 sf_1=0.000000 sf_2=0.000000 >"$p/$gyro.scale_factor"
	entry $gyro.compensation_matrix NA $one >"$p/$gyro.compensation_matrix"
	magnet accuracy=int:3 bias_0=flt:1.700000 bias_1=flt:-0.900000 bias_2=flt:0.300000 >"$p/$mag.bias"
}
magnet() { whole $mag.bias "$@"; }
quiet() { if grep -Eq '0\.021|0\.031|1\.7|0\.9000|77\.' "$t/log"; then fail "I: a value in the log: $(cat "$t/log")"; fi; }
learned
run
for f in $gyro $gyro.bias $gyro.scale_factor $gyro.compensation_matrix; do is $f persist "$f is this phone's"; done
is $mag.bias persist "the magnetometer's offset too, which the package has not"
quiet
if [ "$(stat -c '%Y %a' "$out/fw/sensors/registry/$mag.bias")" = "$(stat -c %Y "$reg") 644" ]; then
	ok "I: as old as the package's folder, for everybody to read"
else fail "I: time or mode of $mag.bias"; fi
if [ ! -e "$out/fw/sensors/registry/$mag" ]; then ok "I: no entry above it, for persist has none"; else fail "I: $mag from nowhere"; fi
learned
whole $mag bias=grp: >"$p/$mag"
run
is $mag persist "and the one above it where there is one"
echo oneplus,enchilada | tr '\n' '\0' >"$tree"
run "$persist.img"
is $gyro.bias package "where the chip is not turned to the factory's axes, not the gyroscope's"
is $mag.bias persist "but the magnetometer's"
printf 'oneplus,fajita\0qcom,sdm845\0' >"$tree"
# worse WHAT FILE: FILE as on standard input: no offset of the magnetometer, or the package's of the gyroscope; the rest stays
worse() {
	learned
	cat >"$p/$2"
	run
	quiet
	case $2 in
	$mag*)
		if [ ! -e "$out/fw/sensors/registry/$mag.bias" ] && [ ! -e "$out/fw/sensors/registry/$mag" ]; then ok "I: $1"; else fail "I: $1"; fi
		is $gyro.bias persist "but the gyroscope's"
		;;
	*)
		is $gyro.bias package "$1"
		[ "$(seen $gyro)" = "$(cat "$reg/$gyro")" ] || fail "I: $1: half of the group"
		is $mag.bias persist "but the magnetometer's"
		;;
	esac
}
ver=5
magnet accuracy=int:3 bias_0=flt:77.000000 bias_1=flt:0.000000 bias_2=flt:0.000000 >"$t/in"
worse "no offset of more than 1000 µT" $mag.bias <"$t/in"
magnet accuracy=int:0 bias_0=flt:1.700000 bias_1=flt:0.000000 bias_2=flt:0.000000 >"$t/in"
worse "nor one the sensor core did not trust" $mag.bias <"$t/in"
magnet accuracy=int:3 bias_0=flt:0.000000 bias_1=flt:0.000000 bias_2=flt:0.000000 >"$t/in"
worse "nor one of zeros" $mag.bias <"$t/in"
magnet accuracy=int:3 bias_0=flt:inf bias_1=flt:0.000000 bias_2=flt:0.000000 >"$t/in"
worse "nor inf" $mag.bias <"$t/in"
magnet accuracy=flt:3 bias_0=flt:1.700000 bias_1=flt:0.000000 bias_2=flt:0.000000 >"$t/in"
worse "nor with another type" $mag.bias <"$t/in"
magnet accuracy=int:3 bias_0=flt:1.700000 bias_1=flt:0.000000 >"$t/in"
worse "nor with a field less" $mag.bias <"$t/in"
magnet accuracy=int:3 bias_0=flt:1.700000 bias_1=flt:0.000000 bias_2=flt:0.000000 | sed 's/"NA"/"a b"/' >"$t/in"
worse "nor with an odd owner" $mag.bias <"$t/in"
whole $mag other=grp: >"$t/in"
worse "nor below an entry that does not fit" $mag <"$t/in"
entry $gyro.bias NA bias_0=0.021000 bias_1=0.900000 bias_2=0.000000 >"$t/in"
worse "no gyroscope that turns by 50 degrees a second at rest" $gyro.bias <"$t/in"
whole $gyro timestamp=int:-1 accuracy=int:2 $groups >"$t/in"
worse "nor a time before the first" $gyro <"$t/in"
whole $gyro timestamp=int:1e9 accuracy=int:2 $groups >"$t/in"
worse "nor a whole number written otherwise" $gyro <"$t/in"
: >"$t/in"
worse "nor with a file of it empty" $gyro.scale_factor <"$t/in"

name=G
has() { if grep -qxF -- "$2" "$1"; then ok "G: $2"; else fail "G: not in $(basename "$1"): $2"; fi; }
has "$unit" 'ConditionFirmware=device-tree-compatible(qcom,sdm845)'
has "$unit" "Wants=$device"
has "$unit" "After=$device"
has "$t/root/usr/lib/systemd/system/$device.d/50-atoll.conf" 'JobRunningTimeoutSec=5s'
has "$unit" 'DevicePolicy=closed'
has "$unit" 'DeviceAllow=/dev/disk/by-partlabel/persist r'
has "$unit" 'ProtectSystem=strict'
has "$unit" 'RuntimeDirectory=atoll-sensor-calibration'
has "$unit" 'RemainAfterExit=yes'
has "$rules" 'SUBSYSTEM=="misc", KERNEL=="fastrpc-*", TEST=="/run/atoll-sensor-calibration/axes", ENV{ACCEL_MOUNT_MATRIX}="-1, 0, 0; 0, -1, 0; 0, 0, 1"'
has "$axes" 'ConditionPathExists=/run/atoll-sensor-calibration/axes'
has "$axes" 'After=atoll-sensor-calibration.service'
has "$axes" 'Before=hexagonrpcd.service iio-sensor-proxy.service'
has "$axes" 'ExecStart=/usr/bin/udevadm trigger --action=change --settle --subsystem-match=misc --sysname-match=fastrpc-*'
if command -v udevadm >/dev/null 2>&1; then
	if udevadm verify --no-summary "$rules"; then ok "G: udevadm verify"; else fail "G: udevadm verify"; fi
else echo "  skip: no udevadm"; fi
has "$dropin" 'Wants=atoll-sensor-calibration.service atoll-sensor-axes.service'
has "$dropin" 'After=atoll-sensor-calibration.service atoll-sensor-axes.service'
has "$dropin" 'EnvironmentFile=-/run/atoll-sensor-calibration/env'
if [ "$(grep -c '^DeviceAllow' "$unit")" = 1 ]; then ok "G: no other device"; else fail "G: other devices"; fi

[ "$FAILS" = 0 ] || { echo "sensor-calibration.sh: $FAILS failed"; exit 1; }
echo "sensor-calibration.sh: ok"
