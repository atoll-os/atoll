#!/usr/bin/python3
"""What an encrypted folder costs on this phone, against a plain one beside it. Not run on a phone yet.

    sudo measure.py FOLDER PART [--in-place]

PART, each about a minute or less:
    files   write and read 256 MB, 2000 small files, 300 SQLite commits
    power   the battery's current while 40 MB/s are read, 25 s plain and 25 s encrypted (screen off, no cable)
    pin     the time of one Argon2id at 128 MiB (openssl)

FOLDER must be new; it is deleted at the end. By default the test runs in an ext4 image file in it, so the phone's own
file system stays as it is. The CPU does the encryption there: a loop device does not reach the UFS controller's engine.
--in-place tests in FOLDER itself, on a file system that has `encrypt` already (the test phone, stage 2), so with
`inlinecrypt` in its mount options the engine is measured. Needs 1.2 GB. The caches of the whole phone are dropped.
Nothing personal is read; the key is random and goes at the end.
"""
import glob, os, shutil, sqlite3, statistics, struct, subprocess, sys, time

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import convert

MB = 1 << 20
REMOVE_KEY = 0xC0406618


def drop():
    os.sync()
    with open("/proc/sys/vm/drop_caches", "w") as f:
        f.write("3")


def timed(what):
    began = time.monotonic()
    what()
    return time.monotonic() - began


def write_large(folder):
    block = os.urandom(MB)
    with open(folder + "/large", "wb") as f:
        for _ in range(256):
            f.write(block)
        f.flush(); os.fsync(f.fileno())


def read_large(folder):
    with open(folder + "/large", "rb", buffering=0) as f:
        while f.read(MB):
            pass


def write_small(folder):
    os.mkdir(folder + "/small")
    for i in range(2000):
        with open(f"{folder}/small/{i}", "wb") as f:
            f.write(os.urandom(4096 + i * 4))
    convert.sync_fs(folder)


def read_small(folder):
    for i in range(2000):
        with open(f"{folder}/small/{i}", "rb") as f:
            f.read()


def commits(folder):
    base = sqlite3.connect(folder + "/base.sqlite", isolation_level=None)
    base.execute("create table t (x)")
    for _ in range(300):
        base.execute("insert into t values (randomblob(200))")
    base.close()


def files(plain, secret):
    rows = {}
    # plain, encrypted, encrypted, plain: a phone that gets warm does not favour one of them
    for name, folder in (("plain", plain), ("encrypted", secret), ("encrypted", secret), ("plain", plain)):
        for test in (write_large, read_large, write_small, read_small, commits):
            drop()
            rows.setdefault(test.__name__, {}).setdefault(name, []).append(timed(lambda: test(folder)))
        for entry in os.listdir(folder):
            path = f"{folder}/{entry}"
            shutil.rmtree(path) if os.path.isdir(path) else os.unlink(path)
    for test, r in rows.items():
        a, b = (statistics.mean(r[n]) for n in ("plain", "encrypted"))
        print(f"{test:12} plain {a:6.2f} s  encrypted {b:6.2f} s  {100 * (b / a - 1):+.0f} %  {r}")


def power(plain, secret):
    gauges = [g for g in glob.glob("/sys/class/power_supply/*/current_now")
              if open(os.path.dirname(g) + "/type").read().strip() == "Battery"]
    if not gauges:
        sys.exit("no battery with a current_now")
    for folder in (plain, secret):
        write_large(folder)
    for name, folder in (("plain", plain), ("encrypted", secret)):
        drop()
        began, blocks, seen, cpu = time.monotonic(), 0, [], time.process_time()
        busy = [int(x) for x in open("/proc/stat").readline().split()[1:]]
        f = open(folder + "/large", "rb", buffering=0)
        while (now := time.monotonic() - began) < 25:
            if not f.read(4 * MB):
                f.seek(0); drop()
                continue
            blocks += 1
            if now > 5 and blocks % 5 == 0:
                seen.append(abs(int(open(gauges[0]).read())) / 1000)
            time.sleep(max(0, blocks / 10 - (time.monotonic() - began)))
        f.close()
        after = [b - a for a, b in zip(busy, (int(x) for x in open("/proc/stat").readline().split()[1:]))]
        print(f"{name:9} {statistics.median(seen):6.0f} mA (median of {len(seen)}), {blocks * 4 / 25:.0f} MB/s, "
              f"CPU busy {100 - 100 * (after[3] + after[4]) / sum(after):.1f} %")


def pin():
    for passes in (1, 4):
        took = min(timed(lambda: subprocess.run(
            ["openssl", "kdf", "-keylen", "32", "-kdfopt", "pass:not a real one", "-kdfopt", "hexsalt:" + "00" * 16,
             "-kdfopt", f"iter:{passes}", "-kdfopt", "memcost:131072", "-kdfopt", "lanes:1", "ARGON2ID"],
            check=True, capture_output=True)) for _ in range(3))
        print(f"Argon2id 128 MiB, {passes} passes, one core: {took:.2f} s")


def main():
    arguments = [a for a in sys.argv[1:] if a != "--in-place"]
    parts = {"files": files, "power": power, "pin": pin}
    if len(arguments) != 2 or arguments[1] not in parts:
        sys.exit(__doc__)
    if arguments[1] == "pin":
        return pin()
    work, in_place, mounted, identifier = os.path.abspath(arguments[0]), "--in-place" in sys.argv, False, None
    os.mkdir(work, 0o700)  # fails if it is there: nothing of anybody's is touched
    top = work
    try:
        if not in_place:
            top = work + "/mnt"
            os.mkdir(top)
            with open(work + "/image", "wb") as f:
                os.posix_fallocate(f.fileno(), 0, 1100 * MB)
            subprocess.run(["mke2fs", "-q", "-t", "ext4", "-b", "4096", "-O", "encrypt", work + "/image"], check=True)
            subprocess.run(["mount", "-o", "loop,noatime", work + "/image", top], check=True)
            mounted = True
        identifier = convert.add_key(top, os.urandom(64))
        for name in ("plain", "secret"):
            os.mkdir(f"{top}/{name}")
        convert.set_policy(top + "/secret", identifier)
        print("mounted:", [l.split()[3] for l in open("/proc/mounts") if l.split()[1] == top] or "in place")
        parts[arguments[1]](top + "/plain", top + "/secret")
    finally:
        for name in ("plain", "secret"):
            shutil.rmtree(f"{top}/{name}", ignore_errors=True)
        if identifier and in_place:
            convert.ioctl(top, REMOVE_KEY, bytearray(struct.pack("<II32sI20x", 2, 0, identifier, 0)))
        if mounted:
            subprocess.run(["umount", top], check=True)
        shutil.rmtree(work)


if __name__ == "__main__":
    main()
