#!/usr/bin/python3 -I
"""device-zip.py: the Xiaomi Mi 10T Pro's device zip and boot image. Installed from LineageOS recovery after Atoll's
system zip, as the OnePlus 6T's.

  device-zip.py --kernel DIR --hexagonrpc DIR --modem DIR --update-binary FILE --version V --out DIR [--cache DIR]

There is no Nura build for this phone, so nothing is converted: the settings are rootfs/ beside this script. VibeOS's
converter (image/nura/nura-to-vibeos) is loaded for what both need: its initramfs, the zip and its install script.

--kernel DIR: Image, sm8250-xiaomi-apollon.dtb, SOURCE, SHA256SUMS and config-RELEASE
of a release of linux-apollon, and its modules unpacked (RELEASE/).
--hexagonrpc DIR: what hexagonrpc.sh beside this script made, the sensor DSP's file server.
--modem DIR: what modem-tools.sh beside this script made, the modem's file server and the connection for LTE calls.
--update-binary: LineageOS's updater, META-INF/com/google/android/update-binary of its build for this phone.

The zip carries NO firmware of Xiaomi: /usr/lib/atoll-apollon/firmware copies it from the phone's own partitions at the
first start. What linux-firmware may give away (GPU, WLAN) comes from Debian's packages.

OUT gets atoll-V-device-apollon.zip, atoll-V-device-apollon-boot.img (for "fastboot boot") and device-report.txt.
Needs python3, dpkg-deb, zip, zstd, gpgv, openssl and debian-archive-keyring. No root.
"""
import argparse, gzip, hashlib, importlib.machinery, importlib.util, lzma, os, re, shutil, stat, struct, subprocess, sys

HERE = os.path.dirname(os.path.realpath(__file__))
ROOT = os.path.realpath(os.path.join(HERE, '../../..'))
sys.dont_write_bytecode = True


def converter():
    path = os.path.join(ROOT, 'image/nura/nura-to-vibeos')
    loader = importlib.machinery.SourceFileLoader('nura_to_vibeos', path)
    m = importlib.util.module_from_spec(importlib.util.spec_from_loader('nura_to_vibeos', loader))
    loader.exec_module(m)
    return m


C = converter()
DEVICE, NAME, HOST = 'xiaomi-apollon', 'Xiaomi Mi 10T Pro', 'apollon'
# LineageOS says apollon, the bootloader apollo
ANDROID = ['apollon', 'apollo']
DTB = 'sm8250-xiaomi-apollon.dtb'
# as LineageOS's own boot image of this phone, measured on it
HEADER = dict(header_version=2, page_size=4096, kernel_addr=0x8000, ramdisk_addr=0x1000000, second_addr=0,
              tags_addr=0x100, dtb_addr=0x1f00000)
OS_VERSION = 11 << 25 | (2023 - 2000) << 4 | 6
BOOT_PARTITION = 128 << 20
CMDLINE = 'console=tty0 panic=10 loglevel=4 fw_devlink.sync_state=timeout'
DEBS = ['hexagonrpcd', 'libhexagonrpc0.4', 'qrtr-tools', 'libqrtr1']
HEXAGONRPC = ['hexagonrpcd', 'libhexagonrpc.so.0.5']
MODEM = ['tqftpserv', '81voltd']
FIRMWARE = {
    'firmware-qcom-soc': re.compile(r'usr/lib/firmware/qcom/(a650_sqe\.fw|a650_gmu\.bin)$'),
    'firmware-atheros': re.compile(r'usr/lib/firmware/ath11k/QCA6390/hw2\.0/[^/]+$'),
}
# VibeOS's initramfs calls "mdev -s", and mdev gives every device 0660. Until udev has set them right, no service with a
# user of its own can open /dev/null: D-Bus failed six times in a slow start. The first rule that fits counts.
MDEV_CONF = (b'(null|zero|full|random|urandom|tty|ptmx)\t0:0 0666\n'
             b'$MODALIAS=.*\t0:0 0660 @modprobe -q -b "$MODALIAS"\n')
NOP = struct.pack('<I', 0xd503201f)
# where rootfs/ must put its programs, so that dpkg carries them as such
PROGRAMS = re.compile(r'usr/lib/(atoll-apollon|systemd/system-sleep)/')


def kernel_input(d):
    """the release in d, every file of its SHA256SUMS checked"""
    sums = dict(reversed(l.split()) for l in open(os.path.join(d, 'SHA256SUMS')))
    for n in ('Image', DTB, 'SOURCE'):
        if n not in sums:
            C.die('--kernel: SHA256SUMS does not name %s' % n)
    for n, s in sums.items():
        if n.startswith('modules-') and not os.path.exists(os.path.join(d, n)):
            continue  # checked before it was unpacked
        if '/' in n or C.sha256f(os.path.join(d, n)) != s:
            C.die('--kernel: %s does not match SHA256SUMS' % n)
    read = lambda n: C.extract.read_nofollow(os.path.join(d, n))
    image = read('Image')
    if image[56:60] != b'ARM\x64':
        C.die('--kernel: Image is not an arm64 kernel')
    kver = C.bootimg.linux_version(image)
    moddir = os.path.join(d, kver or '-')
    if not os.path.isfile(os.path.join(moddir, 'modules.dep')):
        C.die('--kernel: the kernel is %s, and there is no %s/modules.dep' % (kver, kver))
    return dict(image=image, dtb=read(DTB), kver=kver, moddir=moddir, sums=sums, source=read('SOURCE').decode().strip(),
                config=read('config-' + kver))


def boot_kernel(image):
    """The bootloader reads the size of a kernel in the way of Android 4.19 unless its first word is a nop; with
    the one mainline has there it stops. The nop does nothing, the next word is the jump."""
    return NOP + image[4:]


def firmware_debs(cache, dest):
    """Debian's packages of non-free-firmware, which debfetch does not read; checked against the same signature"""
    arch = C.debfetch.Archive(cache, log=C.log)
    arch.load()
    path = 'non-free-firmware/binary-arm64/Packages.xz'
    for line in open(os.path.join(cache, 'Release.verified'), encoding='utf-8'):
        f = line.split()
        if len(f) == 3 and f[2] == path and len(f[0]) == 64:
            break
    else:
        C.die('Debian lists no ' + path)
    px = C.debfetch._get('%s/dists/%s/%s' % (arch.mirror, arch.suite, path))
    if hashlib.sha256(px).hexdigest() != f[0]:
        C.die('Debian\'s %s does not match its InRelease' % path)
    arch.pkgs = {s['Package']: s for s in C.debfetch.stanzas(lzma.decompress(px).decode())}
    return [arch.fetch(n, dest) for n in FIRMWARE]


def put(P, rel, data, mode=0o644):
    p = os.path.join(P, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'wb') as f:
        f.write(data)
    os.chmod(p, mode)


def carry_firmware(P, debs, work):
    """the files FIRMWARE names, with the notice of their package. Decompressed: the kernel looks in updates/ first"""
    done = []
    for (name, want), (deb, info) in zip(FIRMWARE.items(), debs):
        x = os.path.join(work, 'fw-' + name)
        C.run(['dpkg-deb', '-x', deb, x])
        found = [r for r, st in C.extract.walk(x) if stat.S_ISREG(st.st_mode) and want.match(re.sub(r'\.(xz|zst)$', '', r))]
        if not found:
            C.die('%s has none of the firmware this phone needs' % name)
        for r in sorted(found):
            body = C.extract.read_nofollow(os.path.join(x, r))
            body = lzma.decompress(body) if r.endswith('.xz') else C.unzst(body)
            rel = re.sub(r'\.(xz|zst)$', '', r).replace('usr/lib/firmware/', 'usr/lib/firmware/updates/', 1)
            put(P, rel, body)
            done.append((rel, '%s %s' % (name, info['Version'])))
        put(P, 'usr/share/doc/vibeos-device-%s/copyright.%s' % (DEVICE, name),
            C.extract.read_nofollow(os.path.join(x, 'usr/share/doc', name, 'copyright')))
        shutil.rmtree(x)
    return done


def payload(P, kernel):
    """rootfs/, the modules and what names the phone"""
    shutil.copytree(os.path.join(HERE, 'rootfs'), P, symlinks=True)
    for r, ds, fs in os.walk(P):
        for n in fs:
            p = os.path.join(r, n)
            if not os.path.islink(p):
                os.chmod(p, 0o755 if PROGRAMS.match(os.path.relpath(p, P)) else 0o644)
    kver = kernel['kver']
    shutil.copytree(kernel['moddir'], os.path.join(P, 'usr/lib/modules', kver), symlinks=True)
    S = 'usr/share/vibeos-device/'
    put(P, S + 'hostname', (HOST + '\n').encode())
    put(P, S + 'machine-info', ('PRETTY_HOSTNAME="%s"\nCHASSIS=handset\n' % NAME).encode())
    put(P, S + 'kernel/SOURCE', (kernel['source'] + '\n' + ''.join(
        'sha256 %s  %s\n' % (s, n) for n, s in sorted(kernel['sums'].items()))).encode())
    put(P, S + 'kernel/config-' + kver, kernel['config'])


def programs(P, d, option, names, licences):
    """what hexagonrpc.sh or modem-tools.sh built, with its licences"""
    for n in names:
        body = C.extract.read_nofollow(os.path.join(d, n))
        # ELF, 64 bit, little endian; at 18 the machine: 183 is arm64
        if body[:6] != b'\x7fELF\x02\x01' or body[18:20] != b'\xb7\0':
            C.die('%s: %s is no arm64 program' % (option, n))
        put(P, 'usr/lib/atoll-apollon/' + n, body, 0o755)
    source = C.extract.read_nofollow(os.path.join(d, 'SOURCE'))
    put(P, 'usr/share/doc/vibeos-device-%s/copyright.%s' % (DEVICE, option[2:]),
        source + b''.join(b'\n' + C.extract.read_nofollow(os.path.join(d, n)) for n in licences))
    return source.decode().strip().replace('\n', ', ')


def sensor_server(P, d):
    """hexagonrpcd that lets the DSP write its registry; the unit and the user are those of Debian's package"""
    return programs(P, d, '--hexagonrpc', HEXAGONRPC, ['COPYING'])


def modem_tools(P, d):
    return programs(P, d, '--modem', MODEM, ['COPYING.' + n for n in MODEM])


def call_sound(P):
    """VibeOS's service that opens the call's sound on the audio DSP while a call is on"""
    src = os.path.join(ROOT, 'image/nura/data/q6voice/vibeos-q6voiced')
    units = 'usr/lib/systemd/system/'
    for ext, dst, mode in (('', 'usr/libexec/vibeos-q6voiced', 0o755), ('.service', units + 'vibeos-q6voiced.service', 0o644),
                           ('.sysusers', 'usr/lib/sysusers.d/vibeos-q6voiced.conf', 0o644)):
        with open(src + ext, 'rb') as f:
            put(P, dst, f.read(), mode)
    wants = os.path.join(P, units, 'ModemManager.service.wants')
    os.makedirs(wants, exist_ok=True)
    os.symlink('../vibeos-q6voiced.service', os.path.join(wants, 'vibeos-q6voiced.service'))


def write_deb(P, version, kver, regdb, out):
    scripts = os.path.join(P, 'DEBIAN')
    put(P, 'DEBIAN/control', ('Package: vibeos-device-%s\nVersion: %s\nArchitecture: arm64\nMaintainer: Atoll\n'
        'Section: kernel\nPriority: optional\nProvides: vibeos-device\nConflicts: vibeos-device\nRecommends: %s\n'
        'Description: the %s on Atoll: kernel %s, settings, services\n The device zip unpacks these files into the '
        'system, and the first start registers them.\n' % (DEVICE, version, ', '.join(DEBS), NAME, kver)).encode())
    put(P, 'DEBIAN/postinst', ('''#!/bin/sh
set -e
if [ "$1" = configure ]; then
	# the phone's name, while the system image's own is set
	if [ "$(cat /etc/hostname 2>/dev/null)" = vibeos ]; then
		cp /usr/share/vibeos-device/hostname /etc/hostname
		sed -i "s/^127\\.0\\.1\\.1[[:space:]].*/127.0.1.1\\t$(cat /etc/hostname)/" /etc/hosts
		cp /usr/share/vibeos-device/machine-info /etc/machine-info
	fi
	depmod -a %s || true
%sfi
exit 0
''' % (kver, C.REGDB_POSTINST if regdb == 'upstream' else '')).encode(), 0o755)
    for r, ds, _ in os.walk(P):
        for d in ds:
            if not os.path.islink(os.path.join(r, d)):
                os.chmod(os.path.join(r, d), 0o755)
    C.run(['dpkg-deb', '--root-owner-group', '-Zzstd', '-z9', '-b', P, out],
          env=dict(os.environ, SOURCE_DATE_EPOCH=str(C.EPOCH)))
    shutil.rmtree(scripts)


def boot_image(kernel, busybox):
    class Plain:  # no postmarketOS initramfs to take a list of modules from; storage and ext4 are built in
        bootdir, notes = os.devnull, []
    conf = 'NAME="%s"\nCODENAME=%s\nKVER=%s\nVERSION=%s\n' % (NAME, DEVICE, kernel['kver'], C.VERSION)
    ramdisk, info = C.initramfs(Plain, kernel['kver'], kernel['moddir'], busybox, conf, 'gzip')
    over = C.cpio.Writer()  # unpacked after the first archive, so its file stays
    over.file('etc/mdev.conf', MDEV_CONF)
    ramdisk += gzip.compress(over.bytes(), 9, mtime=0)
    img = C.bootimg.build(dict(HEADER, os_version=OS_VERSION, dtb=kernel['dtb']), boot_kernel(kernel['image']), ramdisk,
                          CMDLINE.encode())
    if len(img) > BOOT_PARTITION:
        C.die('the boot image has %d bytes, the partition %d' % (len(img), BOOT_PARTITION))
    back = C.bootimg.parse(img)
    if back['ramdisk'] != ramdisk or back['dtb'] != kernel['dtb'] or back['kernel'][4:] != kernel['image'][4:]:
        C.die('the boot image does not read back')
    return img, info


def avb_footer(img, name, size):
    """img filled up to a partition of size bytes, with AVB's description of it at the end (avbtool's add_hash_footer
    with the algorithm NONE). From recovery this bootloader starts nothing without one; unlocked, it does not ask who
    signed. In boot the footer changes nothing, so one image serves both."""
    digest = hashlib.sha256(img).digest()
    n = name.encode()
    body = struct.pack('>Q32s4I60x', len(img), b'sha256', len(n), 0, len(digest), 0) + n + digest
    body += bytes(-len(body) % 8)
    desc = struct.pack('>QQ', 2, len(body)) + body
    aux = desc + bytes(-len(desc) % 64)
    head = struct.pack('>4sII2QI10QQII48s80x', b'AVB0', 1, 0, 0, len(aux), 0, *[0] * 6, len(desc), 0, 0, len(desc), 0, 0, 0,
                       b'device-zip.py')
    at = len(img) + -len(img) % 4096
    foot = struct.pack('>4sIIQQQ28x', b'AVBf', 1, 0, len(img), at, len(head + aux))
    if at + len(head + aux) > size - 4096:
        C.die('no room for the AVB footer: the image has %d bytes, the partition %d' % (len(img), size))
    out = bytearray(size)
    out[:len(img)], out[at:at + len(head + aux)], out[-len(foot):] = img, head + aux, foot
    return bytes(out)


def built_in(kernel, names):
    have = {C.mod_name(l.strip()) for l in open(os.path.join(kernel['moddir'], 'modules.builtin')) if l.strip()}
    gone = [n for n in names if n not in have]
    if gone:
        C.die('the initramfs needs %s built into the kernel' % ', '.join(gone))


def debian_debs(cache, dest):
    """DEBS, each with everything it needs either in the system image or among them: a first start has no network"""
    arch = C.debfetch.Archive(cache, log=C.log)
    have = C.debver.PackageSet()
    lists = [os.path.join(ROOT, 'image/nura/data/system-packages.txt'), os.path.join(HERE, '../../image/system-packages.atoll'),
             os.path.join(HERE, '../../image/archive-builds.atoll')]
    joined = os.path.join(dest, 'list')
    os.makedirs(dest)
    with open(joined, 'w') as f:
        f.writelines(open(p).read() + '\n' for p in lists)
    system = C.debver.PackageSet.from_list(joined)
    os.unlink(joined)
    have.ver, have.prov = dict(system.ver), dict(system.prov)
    got = [arch.fetch(n, dest) for n in DEBS]
    for _, s in got:
        have.add(s['Package'], s['Version'], s.get('Provides', ''))
    for _, s in got:
        miss = have.missing(', '.join(filter(None, (s.get('Depends'), s.get('Pre-Depends')))))
        if miss:
            C.die('%s needs what the system image lacks: %s' % (s['Package'], ', '.join(miss)))
    return ['%s %s' % (s['Package'], s['Version']) for _, s in got]


def zip_tree(Z, deb, debs, kernel, img, update_binary, version, work):
    put(Z, 'META-INF/com/google/android/update-binary', C.extract.read_nofollow(update_binary), 0o755)
    script = C.updater_script(NAME, ', '.join(ANDROID), ANDROID, 'ask')
    said = 'VibeOS device layer for the %s, from Nura: kernel, firmware, settings.' % NAME
    if said not in script:
        C.die('the converter\'s updater-script greets in other words now')
    script = script.replace(said, 'Atoll for the %s: kernel, services, settings.' % NAME)
    put(Z, 'META-INF/com/google/android/updater-script', script.encode())
    for name, src in (('vibeos-lib.sh', 'image/zip/vibeos-lib.sh'), ('install.sh', 'image/nura/zip/nura-install.sh')):
        put(Z, name, C.extract.read_nofollow(os.path.join(ROOT, src)), 0o755)
    shutil.copytree(debs, os.path.join(Z, 'debs'))
    C.payload_tar([deb], os.path.join(work, 'x'), os.path.join(Z, 'payload.tar'))
    put(Z, 'boot.img', avb_footer(img, 'recovery', BOOT_PARTITION))
    # ask: into recovery, with Android's start left as it is, or nowhere
    put(Z, 'nura-device.prop', ('device=%s\nname=%s\nkver=%s\nboot_target=ask\nheader=2\nsource=%s\n' % (
        DEVICE, NAME, kernel['kver'], kernel['source'].splitlines()[0])).encode())
    line = lambda k, n: '%s %d %s\n' % (k, os.path.getsize(os.path.join(Z, n)), C.sha256f(os.path.join(Z, n)))
    put(Z, 'device-sums.txt', (line('payload', 'payload.tar') + line('bootimg', 'boot.img') + ''.join(
        'deb %s %s\n' % (d, C.sha256f(os.path.join(Z, 'debs', d))) for d in sorted(os.listdir(debs)))).encode())


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for a in ('kernel', 'hexagonrpc', 'modem', 'update-binary', 'version', 'out'):
        ap.add_argument('--' + a, required=True)
    ap.add_argument('--cache', default=os.path.expanduser('~/.cache/nura-to-vibeos'), help='Debian package cache')
    a = ap.parse_args()
    if not re.fullmatch(r'[0-9][A-Za-z0-9.+~-]*', a.version):
        C.die('--version %r: not a version' % a.version)
    if os.path.exists(a.out):
        C.die('%s exists' % a.out)
    work = os.path.join(a.out, 'work')
    os.makedirs(work)
    cache = os.path.join(a.cache, 'debian')
    kernel = kernel_input(a.kernel)
    built_in(kernel, ('ext4', 'loop', 'ufs_qcom', 'libcomposite'))
    n, bad = C.check_modules(kernel['moddir'], kernel['kver'])
    if bad:
        C.die('%d of %d modules are not for %s' % (len(bad), n, kernel['kver']))

    bb, _ = C.debfetch.Archive(cache, log=C.log).fetch('busybox-static', os.path.join(work, 'bb'))
    C.run(['dpkg-deb', '-x', bb, os.path.join(work, 'bbx')])
    img, info = boot_image(kernel, C.extract.read_nofollow(os.path.join(work, 'bbx/usr/bin/busybox')))

    P, debs = os.path.join(work, 'pkg'), os.path.join(work, 'debs')
    carried = debian_debs(cache, debs)
    payload(P, kernel)
    sensors = sensor_server(P, a.hexagonrpc)
    modem = modem_tools(P, a.modem)
    call_sound(P)
    firmware = carry_firmware(P, firmware_debs(cache, os.path.join(work, 'fw')), work)
    regdb = C.regdb_signers(kernel['moddir'], kernel['image'])
    deb = os.path.join(debs, 'vibeos-device-%s_%s_arm64.deb' % (DEVICE, a.version))
    write_deb(P, a.version, kernel['kver'], regdb, deb)

    Z = os.path.join(work, 'zip')
    zip_tree(Z, deb, debs, kernel, img, a.update_binary, a.version, work)
    base = os.path.join(a.out, 'atoll-%s-device-apollon' % a.version)
    out = os.path.abspath(base + '.zip')
    C.make_zip(Z, out, sorted(set(os.listdir(Z)) - {'boot.img'}, key=lambda f: (f != 'META-INF', f)))
    # this one packed: two thirds of it are the empty rest of the partition
    C.run(['zip', '-q', '-6', '-X', out, 'boot.img'], cwd=Z)
    with open(base + '-boot.img', 'wb') as f:
        f.write(img)
    report = ['Atoll %s for the %s (%s)' % (a.version, NAME, DEVICE),
              'kernel: %s, %d modules' % (kernel['source'], n),
              'boot image: %d bytes, sha256 %s' % (len(img), hashlib.sha256(img).hexdigest()),
              '  command line: ' + CMDLINE, '  initramfs: %d modules' % len(info['modules']),
              'zip: %d bytes, sha256 %s' % (os.path.getsize(base + '.zip'), C.sha256f(base + '.zip')),
              'regulatory database signed by: %s' % regdb,
              'sensor DSP served by: ' + sensors, 'modem served by: ' + modem,
              'packages for the first start: ' + ', '.join(carried), 'firmware from Debian:']
    report += ['  %s (%s)' % x for x in firmware]
    report += ['firmware of Xiaomi: none; the phone copies its own at the first start']
    with open(os.path.join(a.out, 'device-report.txt'), 'w') as f:
        f.write('\n'.join(report) + '\n')
    shutil.rmtree(work)
    print('\n'.join(report))


if __name__ == '__main__':
    main()
