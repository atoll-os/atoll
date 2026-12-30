/* SPDX-License-Identifier: MIT
 * SPDX-FileCopyrightText: The Atoll authors
 *
 * reminders.py's stand-in for a suspend, preloaded into the calendar server: the wall clock runs ahead of the monotonic one
 * by the seconds in the file ATOLL_TEST_CLOCK (a 64-bit number, mapped). A suspend is that for a program: the wall clock went
 * on, the monotonic one did not. The kernel ends a timerfd on the wall clock at the resume if its time has come; so does
 * the thread here, which sets such timers again as the file changes. */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdint.h>
#include <stdlib.h>
#include <sys/mman.h>
#include <sys/time.h>
#include <sys/timerfd.h>
#include <time.h>
#include <unistd.h>

#define FDS 1024
static volatile int64_t *ahead;
static struct { int on; int flags; struct itimerspec at; } timers[FDS];
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;
static int (*real_gettime)(clockid_t, struct timespec *);
static int (*real_settime)(int, int, const struct itimerspec *, struct itimerspec *);
static int (*real_create)(int, int);
static int (*real_close)(int);

static void arm(int fd)
{
	struct itimerspec at = timers[fd].at;
	if (at.it_value.tv_sec) {
		at.it_value.tv_sec -= *ahead;
		if (at.it_value.tv_sec < 1)
			at.it_value.tv_sec = 1;
	}
	real_settime(fd, timers[fd].flags, &at, NULL);
}

static void *follow(void *unused)
{
	int64_t seen = *ahead;
	for (;; usleep(20000)) {
		if (*ahead == seen)
			continue;
		pthread_mutex_lock(&lock);
		seen = *ahead;
		for (int fd = 0; fd < FDS; fd++)
			if (timers[fd].on == 2)
				arm(fd);
		pthread_mutex_unlock(&lock);
	}
	return unused;
}

__attribute__((constructor)) static void start(void)
{
	pthread_t thread;
	int fd = open(getenv("ATOLL_TEST_CLOCK"), O_RDONLY | O_CLOEXEC);
	real_gettime = dlsym(RTLD_NEXT, "clock_gettime");
	real_settime = dlsym(RTLD_NEXT, "timerfd_settime");
	real_create = dlsym(RTLD_NEXT, "timerfd_create");
	real_close = dlsym(RTLD_NEXT, "close");
	ahead = mmap(NULL, sizeof *ahead, PROT_READ, MAP_SHARED, fd, 0);
	if (ahead == MAP_FAILED)
		abort();
	pthread_create(&thread, NULL, follow, NULL);
}

int clock_gettime(clockid_t clock, struct timespec *now)
{
	if (!real_gettime)
		real_gettime = dlsym(RTLD_NEXT, "clock_gettime");
	int r = real_gettime(clock, now);
	if (ahead && (clock == CLOCK_REALTIME || clock == CLOCK_REALTIME_COARSE))
		now->tv_sec += *ahead;
	return r;
}

time_t time(time_t *out)
{
	struct timespec now;
	clock_gettime(CLOCK_REALTIME, &now);
	if (out)
		*out = now.tv_sec;
	return now.tv_sec;
}

int gettimeofday(struct timeval *restrict tv, void *restrict tz)
{
	struct timespec now;
	(void) tz;
	clock_gettime(CLOCK_REALTIME, &now);
	tv->tv_sec = now.tv_sec;
	tv->tv_usec = now.tv_nsec / 1000;
	return 0;
}

int timerfd_create(int clock, int flags)
{
	int fd = real_create(clock, flags);
	if (fd >= 0 && fd < FDS)
		timers[fd].on = clock == CLOCK_REALTIME;
	return fd;
}

int timerfd_settime(int fd, int flags, const struct itimerspec *at, struct itimerspec *old)
{
	if (fd < 0 || fd >= FDS || !timers[fd].on || !(flags & TFD_TIMER_ABSTIME))
		return real_settime(fd, flags, at, old);
	pthread_mutex_lock(&lock);
	timers[fd].on = 2;
	timers[fd].flags = flags;
	timers[fd].at = *at;
	arm(fd);
	pthread_mutex_unlock(&lock);
	return 0;
}

int close(int fd)
{
	if (fd >= 0 && fd < FDS)
		timers[fd].on = 0;
	return real_close ? real_close(fd) : 0;
}
