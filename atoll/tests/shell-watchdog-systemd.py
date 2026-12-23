# shell-watchdog-shell.sh's stand-in for systemd's side of the watchdog (sd_notify(3)): takes the messages on the socket
# argv[1], keeps the limit that WATCHDOG_USEC sets, and kills their sender once WATCHDOG=1 stays away for that long.
# Says on argv[2] what came.
import os, signal, socket, struct, sys, time

s = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
s.setsockopt(socket.SOL_SOCKET, socket.SO_PASSCRED, 1)
s.bind(sys.argv[1])
log = open(sys.argv[2], 'w', buffering=1)
limit, last, pid = 0, 0, 0
while True:
    s.settimeout(max(0.01, last + limit - time.monotonic()) if limit else None)
    try:
        data, anc, _, _ = s.recvmsg(4096, socket.CMSG_SPACE(12))
    except TimeoutError:
        print(f'KILLED limit {limit:.0f}', file=log)
        os.kill(pid, signal.SIGKILL)
        break
    pid = struct.unpack('3i', anc[0][2])[0]
    for line in data.decode().split('\n'):
        if line.startswith('WATCHDOG_USEC='):
            limit = int(line[14:]) / 1e6
            print(f'LIMIT {limit:.0f}', file=log)
        elif line == 'WATCHDOG=1':
            last = time.monotonic()
            print('BEAT', file=log)
        elif line == 'READY=1':
            print('READY', file=log)
