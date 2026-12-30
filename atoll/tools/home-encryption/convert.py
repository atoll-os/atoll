#!/usr/bin/python3
"""Prototype: move a folder with data under an fscrypt key, so that a power cut at any moment loses nothing.

    convert.py --prototype copy   FOLDER KEYFILE    FOLDER becomes encrypted, the original stays as FOLDER.plain
    convert.py --prototype finish FOLDER            FOLDER.plain is deleted and the free space trimmed
    convert.py --prototype state  FOLDER

A prototype for docs/plans/home-encryption.md, run by crash-test.py on a file image in a virtual machine. Not for a
phone: KEYFILE is a raw 64-byte key, and nothing here stops the programs that use the folder.

fscrypt encrypts empty folders only, so the data is copied. The steps, and what a start after a cut finds:

    copy     FOLDER plain, FOLDER.encrypting encrypted     the copy is thrown away and made again
    swapped  FOLDER encrypted, FOLDER.encrypting plain     only the name of the original is missing
    kept     FOLDER encrypted, FOLDER.plain plain          the owner tries the phone, then finish
    done     FOLDER encrypted

FOLDER is whole at every moment: the copy is compared and on the disk (syncfs) before one renameat2(RENAME_EXCHANGE)
puts it in the original's place. The same order as in Phonewave's phonewave-encryption (MIT), written anew.
"""
import ctypes, errno, fcntl, hashlib, os, shutil, stat, struct, sys

# linux/fscrypt.h
SET_POLICY, ADD_KEY, GET_POLICY_EX = 0x800C6613, 0xC0506617, 0xC0096616
AES_256_XTS, AES_256_CTS, PAD_32 = 1, 4, 3
SPARE = 32 << 20  # free space left over after the copy; a phone needs far more
libc = ctypes.CDLL(None, use_errno=True)


def ioctl(path, request, data):
    fd = os.open(path, os.O_RDONLY)
    try:
        fcntl.ioctl(fd, request, data)
    finally:
        os.close(fd)
    return data


def add_key(path, raw):
    """the key for the file system of `path`; its identifier"""
    arg = bytearray(struct.pack("<II32sII32x", 2, 0, b"", len(raw), 0) + raw)
    return bytes(ioctl(path, ADD_KEY, arg)[8:24])


def set_policy(folder, identifier):
    ioctl(folder, SET_POLICY, bytearray(struct.pack("<BBBB4x16s", 2, AES_256_XTS, AES_256_CTS, PAD_32, identifier)))


def encrypted(folder):
    try:
        ioctl(folder, GET_POLICY_EX, bytearray(struct.pack("<Q24s", 24, b"")))
        return True
    except OSError as e:
        if e.errno in (errno.ENODATA, errno.EOPNOTSUPP):
            return False
        raise


def checked(result):
    if result:
        raise OSError(ctypes.get_errno(), os.strerror(ctypes.get_errno()))


def sync_fs(path):
    fd = os.open(path, os.O_RDONLY)
    try:
        checked(libc.syncfs(fd))
    finally:
        os.close(fd)


def exchange(a, b):
    checked(libc.renameat2(-100, os.fsencode(a), -100, os.fsencode(b), 2))


def listing(top):
    """every entry of `top` with all that a copy has to keep"""
    out, links = [], {}
    for folder, folders, files in os.walk(top, onerror=lambda e: (_ for _ in ()).throw(e)):
        folders.sort()
        for name in ["."] * (folder == top) + sorted(folders + files):
            path = os.path.join(folder, name)
            s = os.lstat(path)
            relative = os.path.relpath(path, top)
            content = ""
            if stat.S_ISREG(s.st_mode):
                with open(path, "rb") as f:
                    content = hashlib.file_digest(f, "blake2b").hexdigest()
            elif stat.S_ISLNK(s.st_mode):
                content = os.readlink(path)
            first = links.setdefault((s.st_dev, s.st_ino), relative)
            attributes = {n: os.getxattr(path, n, follow_symlinks=False).hex()
                          for n in sorted(os.listxattr(path, follow_symlinks=False))}
            size = 0 if stat.S_ISDIR(s.st_mode) else s.st_size
            out.append([relative, s.st_mode, s.st_uid, s.st_gid, size, s.st_mtime_ns, first, content, attributes])
    return sorted(out, key=lambda entry: entry[0])


def state(folder):
    copy, plain = folder + ".encrypting", folder + ".plain"
    if not encrypted(folder):
        return "copy" if os.path.isdir(copy) else "plain"
    return "swapped" if os.path.isdir(copy) else "kept" if os.path.isdir(plain) else "done"


def used(top):
    return sum(os.lstat(os.path.join(d, n)).st_blocks * 512 for d, ds, fs in os.walk(top) for n in ds + fs)


def copy(folder, identifier):
    new, plain = folder + ".encrypting", folder + ".plain"
    if state(folder) in ("copy", "plain"):
        shutil.rmtree(new, ignore_errors=True)
        v = os.statvfs(folder)
        if v.f_bavail * v.f_frsize < used(folder) + SPARE:
            sys.exit(f"not enough free space for a second copy of {folder}")
        os.mkdir(new, 0o700)
        set_policy(new, identifier)
        checked(os.spawnlp(os.P_WAIT, "cp", "cp", "-a", "--sparse=always", "-T", folder, new))
        if listing(folder) != listing(new):
            sys.exit(f"{new} is not the same as {folder}: nothing changed")
        sync_fs(folder)
        exchange(folder, new)
        sync_fs(folder)
    if state(folder) == "swapped":
        os.rename(new, plain)
        sync_fs(folder)


def finish(folder):
    if state(folder) not in ("kept", "done"):
        sys.exit(f"{folder} is not converted yet")
    shutil.rmtree(folder + ".plain", ignore_errors=True)
    sync_fs(folder)


def main():
    if len(sys.argv) < 4 or sys.argv[1] != "--prototype":
        sys.exit(__doc__)
    what, folder = sys.argv[2], sys.argv[3].rstrip("/")
    if what == "copy":
        with open(sys.argv[4], "rb") as f:
            copy(folder, add_key(folder, f.read()))
    elif what == "finish":
        finish(folder)
    print(state(folder))


if __name__ == "__main__":
    main()
