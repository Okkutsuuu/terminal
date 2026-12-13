#ifndef CPTY_H
#define CPTY_H
#include <sys/types.h>

/// Fork a child on a new pseudo-terminal and exec `path`.
/// Only async-signal-safe calls run between fork and exec, which is why this lives in C.
/// Returns the child pid (or -1) and writes the master fd to *master_fd.
pid_t okk_pty_spawn(const char *path, char *const argv[], char *const envp[],
                    const char *cwd, unsigned short cols, unsigned short rows,
                    int *master_fd);

/// Set the window size on the master. The kernel delivers SIGWINCH to the foreground group.
int okk_pty_resize(int master_fd, unsigned short cols, unsigned short rows);

#endif
