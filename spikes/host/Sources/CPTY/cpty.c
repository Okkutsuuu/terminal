#include "cpty.h"
#include <util.h>
#include <unistd.h>
#include <signal.h>
#include <termios.h>
#include <sys/ioctl.h>
#include <fcntl.h>

pid_t okk_pty_spawn(const char *path, char *const argv[], char *const envp[],
                    const char *cwd, unsigned short cols, unsigned short rows,
                    int *master_fd) {
    struct winsize ws = { .ws_row = rows, .ws_col = cols, .ws_xpixel = 0, .ws_ypixel = 0 };
    int fd = -1;
    pid_t pid = forkpty(&fd, NULL, NULL, &ws);
    if (pid < 0) return -1;
    if (pid == 0) {
        // Child: UTF-8 aware line discipline, default signals, then exec.
        struct termios t;
        if (tcgetattr(STDIN_FILENO, &t) == 0) {
            t.c_iflag |= IUTF8;
            tcsetattr(STDIN_FILENO, TCSANOW, &t);
        }
        sigset_t none; sigemptyset(&none);
        sigprocmask(SIG_SETMASK, &none, NULL);
        for (int s = 1; s < NSIG; s++) signal(s, SIG_DFL);
        if (cwd && cwd[0]) chdir(cwd);
        execve(path, argv, envp);
        _exit(127);
    }
    fcntl(fd, F_SETFD, FD_CLOEXEC);
    *master_fd = fd;
    return pid;
}

int okk_pty_resize(int master_fd, unsigned short cols, unsigned short rows) {
    struct winsize ws = { .ws_row = rows, .ws_col = cols, .ws_xpixel = 0, .ws_ypixel = 0 };
    return ioctl(master_fd, TIOCSWINSZ, &ws);
}
