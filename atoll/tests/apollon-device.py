#!/usr/bin/python3 -I
"""apollon-device.py: the Mi 10T Pro's device folder, without a phone. The firmware script reads made-up partitions
(a super with a vendor in two extents, a boot image with a touch firmware in its packed kernel) and refuses damaged
ones; the power menu hears of an Android only when the recovery partition holds one; every program, unit and link the settings name is in the folder; the boot image has the footer the bootloader
wants in the recovery partition."""
import contextlib, gzip, hashlib, importlib.machinery, importlib.util, io, json, os, re, shutil, struct, subprocess, sys, tempfile, unittest

sys.dont_write_bytecode = True
D = os.path.join(os.path.dirname(os.path.realpath(__file__)), '../device/xiaomi-apollon/rootfs')
loader = importlib.machinery.SourceFileLoader('firmware', os.path.join(D, 'usr/lib/atoll-apollon/firmware'))
F = importlib.util.module_from_spec(importlib.util.spec_from_loader('firmware', loader))
loader.exec_module(F)


loader = importlib.machinery.SourceFileLoader('android', os.path.join(D, 'usr/lib/atoll-apollon/android'))
A = importlib.util.module_from_spec(importlib.util.spec_from_loader('android', loader))
loader.exec_module(A)

loader = importlib.machinery.SourceFileLoader('device_zip', os.path.join(D, '../device-zip.py'))
Z = importlib.util.module_from_spec(importlib.util.spec_from_loader('device_zip', loader))
loader.exec_module(Z)


def super_image(extents, kind=0):
    """liblp's layout: geometry at 4096, the first slot's metadata at 12288"""
    ext = b''.join(struct.pack('<QIQI', n, kind, at, 0) for n, at in extents)
    part = b'vendor'.ljust(36, b'\0') + struct.pack('<IIII', 1, 0, len(extents), 0)
    tables = part + ext
    h = bytearray(256)
    struct.pack_into('<I', h, 0, 0x414C5030)
    struct.pack_into('<I', h, 8, len(h))
    struct.pack_into('<I', h, 44, len(tables))
    h[48:80] = hashlib.sha256(tables).digest()
    struct.pack_into('<6I', h, 80, 0, 1, len(part), len(part), len(extents), 24)
    img = bytearray(32768)
    struct.pack_into('<I', img, 4096, 0x616C4467)
    img[12288:12288 + len(h) + len(tables)] = h + tables
    return img


def boot_image(kernel, version=2):
    h = bytearray(4096)
    h[:8] = b'ANDROID!'
    struct.pack_into('<I', h, 8, len(kernel))
    struct.pack_into('<I', h, 36, 4096 if version < 3 else 0)
    struct.pack_into('<I', h, 40, version)
    return bytes(h) + kernel


class Firmware(unittest.TestCase):
    def test_a_partition_in_two_pieces(self):
        img = super_image([(100, 2048), (50, 9000)])
        self.assertEqual(F.lp_table(io.BytesIO(img), ('vendor',)), [(0, 100, 2048), (100, 50, 9000)])

    def test_a_damaged_super(self):
        whole = super_image([(100, 2048)])
        for at in (4096, 12288, 12288 + 256 + 40):
            img = bytearray(whole)
            img[at] ^= 1
            with self.assertRaises(RuntimeError):
                F.lp_table(io.BytesIO(img), ('vendor',))
        for img, want in ((whole, ('odm',)), (whole[:5000], ('vendor',)), (super_image([(1, 0)], 1), ('vendor',))):
            with self.assertRaises(RuntimeError):
                F.lp_table(io.BytesIO(img), want)

    def test_the_touch_firmware_in_a_kernel(self):
        head = F.TOUCH[0][2]
        blob = head + bytes(range(256)) * 4
        known, F.TOUCH = F.TOUCH, [(len(blob), hashlib.sha256(blob).hexdigest(), head)]
        try:
            # its first bytes once more in front, as in a kernel that holds another version too
            kernel = b'x' * 77 + head + b'other' * 9 + blob + b'y' * 33
            for packed in (kernel, gzip.compress(kernel) + b'device trees'):
                for version in (2, 3):
                    self.assertEqual(F.find_touch(F.boot_kernel(boot_image(packed, version))), blob)
            self.assertIsNone(F.find_touch(kernel.replace(blob, blob[:-1] + b'!')))
        finally:
            F.TOUCH = known
        with self.assertRaises(RuntimeError):
            F.boot_kernel(b'\0' * 4096)

    def test_a_file_is_whole_or_not_there(self):
        with tempfile.TemporaryDirectory() as t:
            F.write(t + '/a/b', b'one')
            F.write(t + '/a/b', b'two')
            self.assertEqual(text(t + '/a/b'), 'two')
            self.assertEqual(os.listdir(t + '/a'), ['b'])

    def test_no_link_of_a_partition_is_followed(self):
        with tempfile.TemporaryDirectory() as t:
            t = os.path.realpath(t)
            F.write(t + '/system/secret', b'secret')
            F.write(t + '/persist/good', b'good')
            os.symlink('../system/secret', t + '/persist/file')
            os.symlink('../system', t + '/persist/folder')
            os.mkfifo(t + '/persist/pipe')
            F.install(t + '/persist/good', t + '/out/good')
            for src in ('file', 'folder/secret', 'pipe'):
                with self.assertRaises((OSError, RuntimeError)):
                    F.install(t + '/persist/' + src, t + '/out/bad')
            self.assertEqual(os.listdir(t + '/out'), ['good'])

    def test_nothing_on_the_phone_is_opened_for_writing(self):
        code = text(F.__loader__.path)
        self.assertIn('"create", "--readonly"', code)
        self.assertIn('"ro,nodev', code)
        modes = re.findall(r'open\((?:dev|part\(name\)), "(\w+)"', code)
        self.assertEqual(modes, ['rb', 'rb'])


class Footer(unittest.TestCase):
    img, size = b'ANDROID!' + bytes(range(256)) * 40, 1 << 20

    def test_it_describes_the_image(self):
        out = Z.avb_footer(self.img, 'recovery', self.size)
        self.assertEqual((len(out), out[:len(self.img)]), (self.size, self.img))
        magic, _, _, length, at, n = struct.unpack_from('>4sIIQQQ', out, self.size - 64)
        self.assertEqual((magic, length, at % 4096, out[at:at + 4]), (b'AVBf', len(self.img), 0, b'AVB0'))
        meta = out[at:at + n]
        self.assertIn(b'recovery' + hashlib.sha256(self.img).digest(), meta)
        self.assertFalse(any(out[len(self.img):at]) or any(out[at + n:self.size - 64]))

    @unittest.skipUnless(shutil.which('avbtool'), 'no avbtool')
    def test_androids_tool_agrees(self):
        with tempfile.TemporaryDirectory() as t:
            f = t + '/recovery.img'
            F.write(f, Z.avb_footer(self.img, 'recovery', self.size))
            subprocess.run(['avbtool', 'verify_image', '--image', f], check=True, stdout=subprocess.DEVNULL)
            F.write(f, bytes(4) + Z.avb_footer(self.img, 'recovery', self.size)[4:])
            bad = subprocess.run(['avbtool', 'verify_image', '--image', f], capture_output=True)
            self.assertNotEqual(bad.returncode, 0)

    def test_an_image_without_room_is_refused(self):
        with self.assertRaises(SystemExit):
            Z.avb_footer(bytes(self.size - 4096), 'recovery', self.size)


class Sensors(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.d, self.P = (os.path.join(self.tmp.name, n) for n in 'dP')
        os.mkdir(self.d)
        self.elf = b'\x7fELF\x02\x01' + bytes(12) + b'\xb7\0' + bytes(44)
        for n, body in (('hexagonrpcd', self.elf), ('libhexagonrpc.so.0.5', self.elf), ('SOURCE', b's\n'), ('COPYING', b'c')):
            self.write(n, body)

    def write(self, n, body):
        with open(os.path.join(self.d, n), 'wb') as f:
            f.write(body)

    def test_the_server_and_its_library_are_carried(self):
        self.assertEqual(Z.sensor_server(self.P, self.d), 's')
        for n in Z.HEXAGONRPC:
            self.assertTrue(os.access(os.path.join(self.P, 'usr/lib/atoll-apollon', n), os.X_OK), n)

    def test_one_for_another_machine_is_refused(self):
        self.write('hexagonrpcd', self.elf[:18] + b'\x3e\0' + bytes(44))
        with contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            Z.sensor_server(self.P, self.d)

    def test_the_registry_lies_where_the_server_lets_it_be_written(self):
        S, R, C = (os.path.join(self.tmp.name, n) for n in 'SRC')
        for d in (S + '/sensors/registry', S + '/sensors/config', C):
            os.makedirs(d)
        for f in (S + '/sensors/registry/a', S + '/sensors/sns_reg_version', *(C + '/' + n for n in ('soc_id', 'revision', 'machine', 'family'))):
            open(f, 'w').close()
        script = re.sub(r'^S=.*$', 'S=%s R=%s C=%s' % (S, R, C), text(D + '/usr/lib/atoll-apollon/sensors'), flags=re.M)
        for _ in range(2):  # a second start begins anew
            subprocess.run(['sh', '-c', script], check=True)
            self.assertEqual(sorted(os.listdir(R + '/sensors/persist')), ['registry', 'sns_reg_version'])
            self.assertEqual(os.listdir(R + '/sensors/persist/registry'), ['a'])


    def test_the_modems_programs_and_the_calls_sound_are_carried(self):
        for n in Z.MODEM:
            self.write(n, self.elf)
            self.write('COPYING.' + n, b'c')
        Z.modem_tools(self.P, self.d)
        Z.call_sound(self.P)
        for n in ('usr/lib/atoll-apollon/tqftpserv', 'usr/lib/atoll-apollon/81voltd', 'usr/libexec/vibeos-q6voiced'):
            self.assertTrue(os.access(os.path.join(self.P, n), os.X_OK), n)
        self.assertTrue(os.path.exists(self.P + '/usr/lib/systemd/system/ModemManager.service.wants/vibeos-q6voiced.service'))


class Modem(unittest.TestCase):
    SCRIPT = D + '/usr/lib/atoll-apollon/modem'
    PARTS = 'modemst1 modemst2 fsg fsc mdm1m9kefs1 mdm1m9kefs2 mdm1m9kefs3 mdm1m9kefsc mdmddr persist persistbak modem'.split()

    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.t = t.name
        for d in ('bin', 'parts'):
            os.mkdir(os.path.join(self.t, d))
        for p in self.PARTS:
            with open(os.path.join(self.t, 'parts', p), 'wb') as f:
                f.write(p.encode() * 100)

    def run_it(self, *args, ro='1'):
        # blockdev: what it was asked to protect, and an answer
        with open(self.t + '/bin/blockdev', 'w') as f:
            f.write('#!/bin/sh\n[ "$1" = --setro ] && echo "$2" >> %s/ro\n[ "$1" = --getro ] && echo %s\nexit 0\n' % (self.t, ro))
        os.chmod(self.t + '/bin/blockdev', 0o755)
        env = dict(os.environ, PATH=self.t + '/bin:' + os.environ['PATH'], STATE=self.t + '/state', PARTS=self.t + '/parts')
        return subprocess.run(['sh', self.SCRIPT, *args], env=env, capture_output=True, text=True)

    def test_the_copies_are_made_once_and_belong_to_the_modem_then(self):
        self.assertEqual(self.run_it('copies').returncode, 0)
        self.assertEqual(sorted(os.listdir(self.t + '/state')), ['m9kefs1', 'm9kefs2', 'm9kefs3', 'mdmddr'])
        self.assertEqual(os.stat(self.t + '/state/m9kefs1').st_mode & 0o777, 0o600)
        with open(self.t + '/state/m9kefs1', 'w') as f:
            f.write('the modem has written this')
        self.assertEqual(self.run_it('copies').returncode, 0)
        self.assertEqual(text(self.t + '/state/m9kefs1'), 'the modem has written this')
        with open(self.t + '/ro') as f:
            self.assertEqual({os.path.basename(p) for p in f.read().split()}, set(self.PARTS))

    def test_without_the_guard_nothing_starts(self):
        r = self.run_it('copies', ro='0')
        self.assertNotEqual(r.returncode, 0)
        self.assertFalse(os.path.exists(self.t + '/state'))

    def test_udev_guards_the_same_partitions(self):
        rule = text(D + '/usr/lib/udev/rules.d/60-atoll-apollon-read-only.rules')
        self.assertEqual(sorted(re.search(r'PARTNAME}=="([^"]+)"', rule).group(1).split('|')), sorted(self.PARTS))

    def test_the_gps_is_unlocked_or_says_so(self):
        with tempfile.TemporaryDirectory() as d:
            for name, body in (('qrtr-lookup', 'echo "  16  2  0  3  28  Location service"'),
                               ('qmi', 'echo "$@" >> %s/asked; echo "   TLV 0x02: $(cat %s/answer)"' % (d, d))):
                with open(os.path.join(d, name), 'w') as f:
                    f.write('#!/bin/sh\n' + body + '\n')
                os.chmod(os.path.join(d, name), 0o755)
            script = os.path.join(d, 'modem')
            with open(script, 'w') as f:
                f.write(text(D + '/usr/lib/atoll-apollon/modem').replace('QMI=/usr/lib/atoll-apollon/apollo-qrtr-seq', 'QMI=%s/qmi' % d))
            for answer, right in (('00000000', True), ('01000100', False)):
                with open(d + '/answer', 'w') as f:
                    f.write(answer)
                r = subprocess.run(['sh', script, 'gps'], env={'PATH': d + ':' + os.environ['PATH']}, capture_output=True, timeout=20)
                self.assertEqual(r.returncode == 0, right, answer)
            self.assertEqual(text(d + '/asked').split('\n')[0], '3 16 003a:01040001000000')

    def test_its_storage_goes_into_copies_only(self):
        E = {}
        exec(compile(text(D + '/usr/lib/atoll-apollon/apollo-efs-sync'), 'efs', 'exec'), dict(E, __name__='efs'), E)
        os.mkdir(self.t + '/s')
        with open(self.t + '/s/m9kefs1', 'wb') as f:
            f.write(b'old' * 10)
        store = E['store']
        store.__globals__.update(E)
        self.assertIsNone(store(self.t + '/s', 'm9kefs1', b'new'))
        with open(self.t + '/s/m9kefs1', 'rb') as f:
            self.assertEqual(f.read(), b'new' + b'old' * 9)
        for name, data in (('m9kefs2', b'x'), ('../x', b'x'), ('persist', b'x'), ('m9kefs1', bytes(30)), ('m9kefs1', b'y' * 31)):
            self.assertIsNotNone(store(self.t + '/s', name, data), name)


def text(path):
    with open(path, encoding='utf-8') as f:
        return f.read()


def cpio(*files):
    out = b''
    for name, body in files + (('TRAILER!!!', b''),):
        n = name.encode() + b'\0'
        out += b'070701' + b'%08x' * 13 % (0, 0o100644, 0, 0, 1, 0, len(body), 0, 0, 0, 0, len(n), 0) + n
        out += b'\0' * (-len(out) % 4) + body
        out += b'\0' * (-len(out) % 4)
    return out


def with_ramdisk(data, kernel=b'k' * 5000, version=2):
    img = bytearray(boot_image(kernel, version))
    struct.pack_into('<I', img, 16, len(data))
    return bytes(img) + b'\0' * (-len(img) % 4096) + data


class Android(unittest.TestCase):
    fstab, recovery = ('first_stage_ramdisk/fstab.qcom', b'x'), ('system/bin/recovery', b'program')
    # an Android's init names the recovery's program too
    init = ('init', b'runs /system/bin/recovery')

    def conf(self, image, before=None):
        with tempfile.TemporaryDirectory() as t:
            conf = t + '/etc/android'
            if before is not None:
                os.mkdir(t + '/etc')
                with open(conf, 'w') as f:
                    f.write(before)
            with open(t + '/image', 'wb') as f:
                f.write(image)
            with contextlib.redirect_stdout(io.StringIO()):
                A.main(t + '/image', conf)
            return text(conf) if os.path.exists(conf) else None

    def test_an_android_is_named(self):
        image = with_ramdisk(gzip.compress(cpio(self.init, self.fstab)))
        for before in (None, 'reboot=recovery\n', 'reboot=other\n'):
            self.assertEqual(self.conf(image, before), 'reboot=recovery\n')

    def test_all_else_is_not(self):
        good = gzip.compress(cpio(self.init, self.fstab))
        for what, image in (
                ('a recovery', with_ramdisk(gzip.compress(cpio(self.init, self.fstab, self.recovery)))),
                ('Atoll', with_ramdisk(gzip.compress(cpio(('init', b'#!/bin/sh'), ('etc/fstab', b''))))),
                ('another header', with_ramdisk(good, version=3)),
                ('cut short', with_ramdisk(good)[:-20]),
                ('no end', with_ramdisk(gzip.compress(cpio(self.init, self.fstab)[:-124]))),
                ('not packed', with_ramdisk(cpio(self.init, self.fstab))),
                ('empty', b''), ('zeros', bytes(9000))):
            for before in (None, 'reboot=recovery\n'):
                self.assertIsNone(self.conf(image, before), what)


class Settings(unittest.TestCase):
    files = [os.path.join(r, n) for r, _, fs in os.walk(D) for n in fs]

    def test_every_link_leads_somewhere(self):
        links = [f for f in self.files if os.path.islink(f)]
        self.assertTrue(links)
        for f in links:
            self.assertFalse(os.path.isabs(os.readlink(f)), f)
            self.assertTrue(os.path.exists(f), f)

    def test_every_program_is_there(self):
        named = set()
        for f in self.files:
            if not os.path.islink(f):
                named |= set(re.findall(r'/usr/lib/atoll-apollon/[a-z0-9-]+', text(f)))
        self.assertGreater(len(named), 7)
        # built, not in rootfs/
        built = {'/usr/lib/atoll-apollon/' + n for n in Z.HEXAGONRPC}
        self.assertIn('/usr/lib/atoll-apollon/hexagonrpcd', named & built)
        built |= {'/usr/lib/atoll-apollon/' + n for n in Z.MODEM}
        for n in named - built:
            self.assertTrue(os.path.isfile(D + n), n)

    def test_every_unit_is_there(self):
        units = os.path.join(D, 'usr/lib/systemd/system')
        for f in self.files:
            if f.startswith(units) or '/udev/' in f:
                for u in re.findall(r'\b(?:atoll-apollon|apollo)-[a-z-]+@?(?=(?:%k)?\.(?:service|timer|path))', text(f)):
                    self.assertTrue([n for n in os.listdir(units) if n.startswith(u + '.')], '%s in %s' % (u, f))

    def test_the_mixer_state_loses_only_the_amplifiers_insides(self):
        one = "\tcontrol.%d {\n\t\tiface MIXER\n\t\tname '%s'\n\t\tvalue 1\n\t}\n"
        names = ['SPK Digital PCM Volume', 'SPK DSP1 Protection cd CAL_R', 'RCV DSP1 Preload Switch',
                 'RCV DSP1 Protection 400a4 HALO_STATE', 'ADC1 Volume']
        state = lambda ns: 'state.X10T {\n%s}\n' % ''.join(one % (i, n) for i, n in enumerate(names) if n in ns)
        with tempfile.TemporaryDirectory() as d:
            f = os.path.join(d, 'asound.state')
            for given, want in ((state(names), state([n for n in names if 'Protection' not in n])),
                                (state(names[:1]), state(names[:1])),
                                (state(names)[:-6], state(names)[:-6])):  # cut off: left alone
                with open(f, 'w') as o:
                    o.write(given)
                subprocess.run(['sh', D + '/usr/lib/atoll-apollon/apollo-alsa-state', f])
                self.assertEqual(text(f), want)
                self.assertEqual(os.listdir(d), ['asound.state'])

    def test_pipewire_waits_for_the_amplifiers(self):
        flag = '/run/atoll-apollon/speakers-done'
        self.assertIn(flag, text(D + '/usr/lib/systemd/system/atoll-apollon-speakers.service'))
        wait = D + '/usr/lib/atoll-apollon/apollo-sound-wait'
        self.assertIn(flag, text(wait))
        with tempfile.TemporaryDirectory() as d:
            subprocess.run(['sh', wait, d], check=True, timeout=5)                    # there
            subprocess.run(['sh', wait, d + '/no', '2'], check=True, timeout=5)       # never comes: starts all the same

    def test_the_cameras_flash_is_no_notification_light(self):
        self.assertIn('KERNEL=="white:flash", ENV{FEEDBACKD_TYPE}=""',
                      text(D + '/usr/lib/udev/rules.d/91-atoll-apollon-light.rules'))
        theme = json.loads(text(D + '/usr/share/feedbackd/themes/qcom,kona-mtp.json'))
        lights = {f['event-name']: f for p in theme['profiles'] for f in p['feedbacks']}
        self.assertEqual(lights['message-missed-notification']['color'], 'white')

    def test_the_ultrasound_runs_with_the_calls_sound_only(self):
        loader = importlib.machinery.SourceFileLoader('ultrasound', D + '/usr/lib/atoll-apollon/apollo-ultrasound')
        U = importlib.util.module_from_spec(importlib.util.spec_from_loader('ultrasound', loader))
        loader.exec_module(U)
        U.log = lambda *m: None

        class Phone:
            def __init__(self):
                self.call, self.links, self.on, self.starts = False, False, False, 0
                self.mixer = {'VoiceMMode1 Calibration': '1', 'RCV Digital PCM Volume': '700'}
            def put(self, name, value): self.mixer[name] = value
            def get(self, name): return self.mixer.get(name, '')
            def sounding(self): return self.call
            def start_links(self): self.links = True; self.starts += 1
            def links_run(self): return self.links
            def stop_links(self): self.links = False
            def engine(self, on): self.on = on; return True
        p = Phone()
        u = U.Ultrasound(p)
        u.tick()
        self.assertEqual((p.links, p.on, len(p.mixer)), (False, False, 2))       # no sound: nothing is touched
        p.call = True
        u.tick()
        self.assertEqual((p.links, p.on), (True, True))
        p.mixer['RCV DSP RX2 Source'] = 'ASPRX1'                                # the UCM's switch of the profile
        u.tick(); u.tick()
        self.assertEqual(p.mixer['RCV DSP RX2 Source'], 'ASPRX2')
        for name, silent, plays in (('VoiceMMode1 Calibration', '2', '1'), ('RCV Digital PCM Volume', '0', '600')):
            p.mixer[name] = silent
            u.tick()
            self.assertFalse(p.on, name)                                        # a deaf engine keeps its last word
            p.mixer[name] = plays
            u.tick()
            self.assertTrue(p.on, name)
        p.links = False                                                         # a link that broke off starts again, not at once
        u.tick()
        self.assertEqual((p.on, p.starts), (False, 1))
        for _ in range(U.RETRY):
            u.tick()
        self.assertEqual((p.links, p.on, p.starts), (True, True, 2))
        p.call = False
        u.tick()
        self.assertEqual((p.links, p.on), (False, False))
        for name, _, after in U.ROUTES:
            if after is not None:
                self.assertEqual(p.mixer[name], after)

    def test_the_top_microphone_is_ready_before_a_call(self):
        ucm = D + '/usr/share/alsa/ucm2/Xiaomi/apollo/'
        for verb in ('HiFi.conf', 'VoiceCall.conf'):
            mic = text(ucm + verb).split('SectionDevice."Mic" {')[1].split('SectionDevice')[0]
            self.assertIn("'ADC3 Switch' 1", mic, verb)
            self.assertNotIn("'ADC3 Switch' 0", mic, verb)

    def test_shared_folders_move_nothing_over_another(self):
        with tempfile.TemporaryDirectory() as t:
            home, there = t + '/home', t + '/there'
            for p, body in ((home + '/a b.txt', 'mine'), (home + '/in/x', 'x'), (there + '/a b.txt', 'theirs')):
                os.makedirs(os.path.dirname(p), exist_ok=True)
                with open(p, 'w') as f:
                    f.write(body)
            script = text(D + '/usr/lib/atoll-apollon/shared-folders')
            gather = re.search(r'^gather\(\) \{\n.*?^\}\n', script, re.M | re.S).group(0)
            subprocess.run(['sh', '-euc', 'as_user() { "$@"; }\n' + gather + 'gather "$1" "$2"', 'sh', home, there], check=True)
            self.assertEqual(text(there + '/a b.txt'), 'theirs')
            self.assertEqual(text(there + '/in/x'), 'x')
            kept = [n for n in os.listdir(there) if n.endswith('-a b.txt')]
            self.assertEqual([text(os.path.join(there, n)) for n in kept], ['mine'])
            self.assertEqual([n for _, _, fs in os.walk(home) for n in fs], [])

    def test_only_real_folders_of_the_user_are_shared(self):
        script = text(D + '/usr/lib/atoll-apollon/shared-folders')
        parts = ''.join(re.search(r'^%s\(\) \{.*?^\}\n' % n, script, re.M | re.S).group(0) for n in ('is_own', 'xdg'))
        parts = parts.replace('= 1000 ]', '= %d ]' % os.getuid())
        self.assertIn('= %d ]' % os.getuid(), parts)
        with tempfile.TemporaryDirectory() as t:
            t = os.path.realpath(t)
            home = t + '/home'
            os.makedirs(home + '/.config')
            os.mkdir(home + '/Bilder')
            os.mkdir(t + '/etc')
            os.symlink(t + '/etc', home + '/Link')

            def ask(what):
                return subprocess.run(['sh', '-c', 'home=$1\nas_user() { "$@"; }\n' + parts + what, 'sh', home],
                                      stdout=subprocess.PIPE, text=True)
            for line, want in (('$HOME/Bilder', '/Bilder'), ('$HOME/a/b/', '/a/b'), ('$HOME/', '/Pictures'),
                               ('/etc', '/Pictures'), ('$HOME/$(touch %s/ran)' % t, '/$(touch %s/ran)' % t)):
                with open(home + '/.config/user-dirs.dirs', 'w') as f:
                    f.write('XDG_MUSIC_DIR="$HOME/x"\nXDG_PICTURES_DIR="%s"\n' % line)
                self.assertEqual(ask('xdg PICTURES Pictures').stdout, home + want + '\n')
            self.assertFalse(os.path.exists(t + '/ran'))
            self.assertEqual(ask('is_own "$home/Bilder"').returncode, 0)
            for bad in ('$home', '$home/', '$home/Link', '$home/../etc', '/etc', '$home/none'):
                self.assertNotEqual(ask('is_own "%s"' % bad).returncode, 0, bad)

    def test_what_writes_for_good_stays_off(self):
        off = re.findall(r'^blacklist (\w+)$', text(D + '/usr/lib/modprobe.d/atoll-apollon.conf'), re.M)
        # the modem starts from copies of its partitions only, which its own script makes first; the secure world to the storage chip; the charge pump needs its own test
        for m in ('sdx55m_pon', 'mhi_sahara', 'qseecom_user', 'fpc1020_tee', 'bq25970_charger'):
            self.assertIn(m, off)
        # tried on the phone, 2026-12-25
        for m in ('ir_spi', 'nxp_nci_i2c', 'aw8695_haptics', 'leds_qcom_flash', 'qcom_camss'):
            self.assertNotIn(m, off)


if __name__ == '__main__':
    unittest.main()
