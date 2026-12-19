#include "cpty.h"
#include <util.h>
#include <errno.h>
#include <unistd.h>
#include <signal.h>
#include <string.h>
#include <termios.h>
#include <sys/ioctl.h>
#include <fcntl.h>
#include <libproc.h>
#include <sys/resource.h>
#include <mach/mach_time.h>

pid_t okk_pty_spawn(const char *path, char *const argv[], char *const envp[],
                    const char *cwd, unsigned short cols, unsigned short rows, int *master_fd, int *refused) {
    struct winsize ws = { .ws_row = rows, .ws_col = cols, .ws_xpixel = 0, .ws_ypixel = 0 };
    int fd = -1;
    pid_t pid = -1;
    if (refused) *refused = 0;
    // The system can refuse a terminal or a process for a moment: seen once in CI while forty
    // sessions were started as others ended. It is asked again, three more times at most and
    // 20 ms apart, and why it refused is kept for whoever has to say so.
    for (int tries = 0; tries < 4; tries++) {
        if (tries) usleep(20000);
        fd = -1;
        pid = forkpty(&fd, NULL, NULL, &ws);
        if (pid >= 0) break;
        if (refused) *refused = errno;
    }
    if (pid < 0) return -1;
    if (pid == 0) {
        // Child: only async-signal-safe calls from here to exec.
        struct termios t;
        if (tcgetattr(STDIN_FILENO, &t) == 0) {
            t.c_iflag |= IUTF8;
            tcsetattr(STDIN_FILENO, TCSANOW, &t);
        }
        sigset_t none; sigemptyset(&none);
        sigprocmask(SIG_SETMASK, &none, NULL);
        for (int s = 1; s < NSIG; s++) signal(s, SIG_DFL);
        if (cwd && cwd[0] && chdir(cwd) != 0) { /* stay where we are */ }
        execve(path, argv, envp);
        _exit(127);
    }
    fcntl(fd, F_SETFD, FD_CLOEXEC);
    // Reads and writes never block: a program that is not reading its input cannot stall the app.
    fcntl(fd, F_SETFL, fcntl(fd, F_GETFL) | O_NONBLOCK);
    *master_fd = fd;
    return pid;
}

int okk_pty_resize(int master_fd, unsigned short cols, unsigned short rows) {
    struct winsize ws = { .ws_row = rows, .ws_col = cols, .ws_xpixel = 0, .ws_ypixel = 0 };
    return ioctl(master_fd, TIOCSWINSZ, &ws);
}

int okk_proc_cwd(pid_t pid, char *buf, int len) {
    struct proc_vnodepathinfo vpi;
    if (proc_pidinfo(pid, PROC_PIDVNODEPATHINFO, 0, &vpi, sizeof(vpi)) != sizeof(vpi)) return -1;
    strlcpy(buf, vpi.pvi_cdir.vip_path, (size_t)len);
    return 0;
}

int okk_proc_name(pid_t pid, char *buf, int len) {
    return proc_name(pid, buf, (uint32_t)len) > 0 ? 0 : -1;
}

double okk_proc_cpu_ms(pid_t pid) {
    struct rusage_info_v2 ri;
    if (proc_pid_rusage(pid, RUSAGE_INFO_V2, (rusage_info_t *)&ri) != 0) return -1;
    // The two times are counted in the kernel's own ticks, which are not nanoseconds on Apple silicon.
    mach_timebase_info_data_t tb;
    if (mach_timebase_info(&tb) != KERN_SUCCESS || tb.denom == 0) return -1;
    return (double)(ri.ri_user_time + ri.ri_system_time) * tb.numer / tb.denom / 1e6;
}
