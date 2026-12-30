#!/usr/bin/python3
"""Cuts the power while convert.py encrypts a folder, at many moments, and looks whether a file was lost.

    crash-test.py WORKFOLDER [--cuts N] [--jobs N] [--seed N] [--naive]

WORKFOLDER is new or empty, best in /dev/shm (1 GB; 40 cuts take about 40 s there); everything happens in files there. No root, no loop device, no key in this computer's
kernel: a virtual machine (QEMU, KVM) with this computer's own kernel mounts the image. It needs a kernel image that
the caller may read, with virtio, ext4 and fscrypt built in (Fedora's has them).

1. An ext4 image is made with the options of Atoll's image (without `encrypt`) and a made-up home in it.
2. One machine converts it, from switching `encrypt` on to the trim at the end. QEMU's blklogwrites logs every write.
3. For each cut the image is built anew as the storage could be then: every write before the last flush, and of the
   later ones a random half, because a storage may keep those or not.
4. A new machine starts from it. The home must have every file, with its content, times, modes, links and attributes,
   before anything is repaired and after the conversion went on to its end. Then e2fsck looks at the image.

--naive converts as a simple script would (copy, delete, rename, nothing synced): the same test must find losses. It
waits 3 s before the rename, in place of the time a large home takes to delete, so that the journal gets ahead of the data.
"""
import argparse, json, os, random, shutil, struct, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
MARK = b"ATOLL-PLAINTEXT-MARK-"
SECTOR, SIZE = 512, 384 << 20
FLUSH, FUA, DISCARD = 1, 2, 4
KERNEL = os.environ.get("KERNEL", f"/usr/lib/modules/{os.uname().release}/vmlinuz")
MODE_ARGS = "console=ttyS0 quiet loglevel=3 panic=-1 rdinit=/init"

GUEST = r'''
import json, os, shutil, subprocess, sys, time
sys.path.insert(0, "/")
import convert as c
def sh(*a): subprocess.run(a, check=True, stdout=subprocess.DEVNULL)
words = open("/proc/cmdline").read().split()
mode, naive = [w[5:] for w in words if w.startswith("mode=")][0], "naive" in words
home, key = "/mnt/home/user", bytes(range(64))
truth = json.load(open("/truth.json")) if mode != "list" else None
def same():
    try:
        return json.loads(json.dumps(c.listing(home))) == truth
    except OSError as e:
        return False
def careless():
    new = home + ".encrypting"
    if os.path.isdir(home):
        shutil.rmtree(new, ignore_errors=True); os.mkdir(new); c.set_policy(new, identifier)
        sh("cp", "-a", "-T", home, new); shutil.rmtree(home); time.sleep(3)
    if os.path.isdir(new): os.rename(new, home)
result = {}
try:
    sh("mount", "-t", "ext4", "-o", "noatime,commit=1", "/dev/vda", "/mnt")
    if mode == "list":
        print("\nRESULT " + json.dumps(c.listing(home)), flush=True); raise SystemExit
    if "encrypt" in subprocess.run(["dumpe2fs", "-h", "/dev/vda"], capture_output=True, text=True).stdout:
        identifier = c.add_key("/mnt", key)
    else:
        sh("tune2fs", "-O", "encrypt", "/dev/vda"); identifier = c.add_key("/mnt", key)
    result["found"] = c.state(home) if os.path.isdir(home) else "gone"
    result["whole"] = same()
    began = time.monotonic()
    if naive: careless()
    else:
        c.copy(home, identifier); result["kept"] = c.state(home) in ("kept", "done"); c.finish(home)
    result["seconds"] = round(time.monotonic() - began, 1)
    result["end"], result["whole_after"] = c.state(home), same()
    sh("fstrim", "/mnt"); sh("umount", "/mnt")
except BaseException as e:
    result["error"] = f"{type(e).__name__}: {e}"[:300]
print("\nRESULT " + json.dumps(result), flush=True)
'''
INIT = """#!/usr/bin/bash
export PATH=/usr/bin:/usr/sbin PYTHONDONTWRITEBYTECODE=1
mount -t devtmpfs dev /dev; mount -t proc proc /proc; mount -t sysfs sys /sys
python3 -I /guest.py
echo o > /proc/sysrq-trigger; sleep 9
"""


def initramfs(work):
    root = os.path.join(work, "root")
    os.makedirs(root + "/usr/bin")
    for d in "dev proc sys mnt tmp usr/lib64 etc".split():
        os.makedirs(f"{root}/{d}", exist_ok=True)
    for link, to in {"bin": "usr/bin", "sbin": "usr/bin", "lib64": "usr/lib64", "lib": "usr/lib64", "usr/sbin": "bin"}.items():
        os.symlink(to, f"{root}/{link}")
    python = os.path.realpath(shutil.which("python3"))
    programs = [python] + [shutil.which(p) for p in "bash mount umount cp sleep tune2fs dumpe2fs fstrim".split()]
    library = os.path.dirname(os.__file__)
    skip = shutil.ignore_patterns("test", "tests", "site-packages", "__pycache__", "idlelib", "tkinter", "ensurepip",
                                  "config-*", "lib2to3", "pydoc_data", "turtledemo", "*.a")
    shutil.copytree(library, root + library, ignore=skip)
    modules = [os.path.join(library, "lib-dynload", m) for m in os.listdir(library + "/lib-dynload")
               if m.startswith(("_ctypes.", "_blake2", "_struct", "fcntl", "_json", "math", "select", "_posixsubprocess"))]
    found = set()
    for binary in programs + modules:
        for word in subprocess.run(["ldd", binary], capture_output=True, text=True).stdout.split():
            if word.startswith("/"):
                found.add(word)
    for lib in found:
        shutil.copy(os.path.realpath(lib), f"{root}/usr/lib64/{os.path.basename(lib)}")
    for p in programs:
        shutil.copy(p, root + "/usr/bin/")
    if os.path.basename(python) != "python3":
        os.symlink(os.path.basename(python), root + "/usr/bin/python3")
    shutil.copy(HERE + "/convert.py", root)
    open(root + "/guest.py", "w").write(GUEST)
    with open(root + "/init", "w") as f:
        f.write(INIT)
    os.chmod(root + "/init", 0o755)
    pack(work, root)


def pack(work, root):
    """the files of `root` at the end of the initramfs; the kernel unpacks one archive after the other"""
    names = subprocess.run(["find", ".", "-print0"], cwd=root, capture_output=True, check=True).stdout
    with open(work + "/initramfs", "ab") as out:
        subprocess.run(["cpio", "-0", "-o", "-H", "newc", "--quiet", "-R", "0:0"], cwd=root, input=names, stdout=out,
                       check=True)
    shutil.rmtree(root)


def make_home(top, dice):
    """about 40 MB: many small files, some large ones, and what copies like to lose"""
    os.makedirs(top)
    for i in range(400):
        d = f"{top}/.config/app{i % 37}/ä {i % 5}"
        os.makedirs(d, exist_ok=True)
        with open(f"{d}/file{i}", "wb") as f:
            f.write(MARK + str(i).encode() + dice.randbytes(dice.randrange(0, 20000)))
    os.makedirs(top + "/Pictures")
    for i in range(12):
        with open(f"{top}/Pictures/{i}.jpg", "wb") as f:
            f.write((MARK + dice.randbytes(4096)) * 700)
    with open(top + "/sparse", "wb") as f:
        f.seek(5 << 20); f.write(MARK); f.truncate(9 << 20)
    os.link(top + "/Pictures/0.jpg", top + "/hard link")
    os.symlink("Pictures/1.jpg", top + "/link"); os.symlink("/nowhere", top + "/dangling")
    os.mkdir(top + "/empty folder", 0o700); os.mkfifo(top + "/fifo")
    os.chmod(top + "/Pictures/2.jpg", 0o400); os.chmod(top + "/Pictures", 0o2750)
    os.setxattr(top + "/Pictures/3.jpg", "user.atoll", b"kept")
    for d, ds, fs in os.walk(top, topdown=False):
        for n in fs + ds:
            os.utime(os.path.join(d, n), ns=(10**18, 10**18 + dice.randrange(10**17)), follow_symlinks=False)
    os.utime(top, ns=(10**18, 10**18))


def machine(image, work, mode, naive, log=None):
    drive = ["-blockdev", f"driver=file,filename={image},node-name=f,discard=unmap"]
    if log:
        drive += ["-blockdev", f"driver=file,filename={log},node-name=l",
                  "-blockdev", "driver=blklogwrites,node-name=d,file=f,log=l,discard=unmap"]
    drive += ["-device", f"virtio-blk-pci,drive={'d' if log else 'f'}"]
    run = subprocess.run(["qemu-system-x86_64", "-accel", "kvm", "-cpu", "host", "-m", "768", "-nodefaults", "-no-reboot",
                          "-display", "none", "-serial", "stdio", "-kernel", KERNEL, "-initrd", work + "/initramfs",
                          "-append", f"{MODE_ARGS} mode={mode}{' naive' if naive else ''}", *drive],
                         stdin=subprocess.DEVNULL, capture_output=True, text=True, errors="replace", timeout=120)
    for line in run.stdout.splitlines():
        if line.startswith("RESULT "):
            return json.loads(line[7:])
    return {"error": "no result: " + (run.stdout + run.stderr)[-600:]}


def entries(log):
    """dm-log-writes' format: a super block, then an entry's header (a sector) and its data"""
    with open(log, "rb") as f:
        magic, _version, count, sector = struct.unpack("<QQQI", f.read(28))
        assert magic == 0x6A736677736872 and sector == SECTOR, "not a write log"
        at = SECTOR
        for _ in range(count):
            f.seek(at)
            where, length, flags, _data = struct.unpack("<QQQQ", f.read(32))
            yield where * SECTOR, length * SECTOR, flags, at + SECTOR
            at += SECTOR + (0 if flags & DISCARD else length * SECTOR)


def cut_image(base, log, writes, cut, image, dice):
    """`base` after the first `cut` entries of the log"""
    subprocess.run(["cp", "--sparse=always", "--reflink=auto", base, image], check=True)
    safe = max([i for i in range(cut) if writes[i][2] & FLUSH], default=0)
    lost = 0
    with open(log, "rb") as source, open(image, "r+b") as out:
        for i, (where, length, flags, data) in enumerate(writes[:cut]):
            if not length:
                continue
            if i > safe and not flags & FUA and dice.random() < 0.5:
                lost += 1
                continue
            source.seek(data); out.seek(where)
            out.write(bytes(length) if flags & DISCARD else source.read(length))
    return lost


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("work"); p.add_argument("--cuts", type=int, default=40); p.add_argument("--jobs", type=int, default=3)
    p.add_argument("--seed", type=int, default=1); p.add_argument("--naive", action="store_true")
    a = p.parse_args()
    work, dice = os.path.abspath(a.work), random.Random(a.seed)
    os.makedirs(work, exist_ok=True)
    if os.listdir(work):
        sys.exit(f"{work} is not empty")
    make_home(work + "/tree/home/user", dice)
    base, image, log = (f"{work}/{n}.img" for n in ("base", "converted", "log"))
    with open(base, "wb") as f:
        f.truncate(SIZE)
    # as image/build-base.sh makes the phones' file system
    subprocess.run(["mke2fs", "-q", "-t", "ext4", "-b", "4096", "-I", "256", "-O", "^orphan_file,^metadata_csum_seed", "-d",
                    work + "/tree", base], check=True)
    shutil.rmtree(work + "/tree")
    initramfs(work)
    # what the home holds, as a machine sees it before anything happened
    truth = machine(base, work, "list", False)
    if not isinstance(truth, list) or len(truth) < 400:
        sys.exit(f"FAIL: the home cannot be read: {str(truth)[:600]}")
    os.mkdir(work + "/root")
    with open(work + "/root/truth.json", "w") as f:
        json.dump(truth, f)
    pack(work, work + "/root")
    subprocess.run(["cp", "--sparse=always", base, image], check=True)
    open(log, "wb").close()
    first = machine(image, work, "convert", a.naive, log)
    print("the conversion without a cut:", json.dumps(first))
    if first.get("error") or not first["whole_after"]:
        sys.exit("FAIL: the conversion itself failed")
    before, after = (open(i, "rb").read().count(MARK) for i in (base, image))
    print(f"the mark of the plain files in the raw image: {before} times before, {after} after the trim")
    writes = list(entries(log))
    flushes = [i for i, w in enumerate(writes) if w[2] & FLUSH]
    # a quarter of the cuts anywhere, the others just before and after a flush, where one step ends and the next begins
    anywhere = dice.sample(range(1, len(writes)), min(a.cuts // 4, len(writes) - 1))
    edges = dice.sample([i + d for i in flushes for d in (0, 1, 2)], min(a.cuts - len(anywhere), 3 * len(flushes)))
    cuts = sorted(min(c, len(writes)) for c in anywhere + edges)
    print(f"{len(writes)} writes, {len(flushes)} flushes, {len(cuts)} cuts")

    def one(job):
        n, cut = job
        part = f"{work}/cut{n}.img"
        lost = cut_image(base, log, writes, cut, part, random.Random(f"{a.seed}-{n}"))
        r = machine(part, work, "recover", a.naive)
        fsck = subprocess.run(["e2fsck", "-fn", part], capture_output=True, text=True)
        os.unlink(part)
        good = not r.get("error") and r["whole"] and r["whole_after"] and r["end"] == "done" and fsck.returncode == 0
        return cut, lost, good, r, fsck.returncode

    bad, found = 0, {}
    with ThreadPoolExecutor(a.jobs) as pool:
        for cut, lost, good, r, fsck in pool.map(one, enumerate(cuts)):
            found[r.get("found", "?")] = found.get(r.get("found", "?"), 0) + 1
            if not good:
                bad += 1
                print(f"  LOST at write {cut} ({lost} writes dropped), e2fsck {fsck}: {json.dumps(r)[:240]}")
    print("found after the cuts:", json.dumps(found))
    print(f"{'FAIL' if bad else 'ok'}: {bad} of {len(cuts)} cuts lost something")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
