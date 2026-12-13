#ifndef OKK_CPTY_H
#define OKK_CPTY_H
#include <sys/types.h>

/// Fork a child on a new pseudo-terminal and exec `path` with `argv` and `envp` in `cwd`.
/// Returns the child pid (or -1) and stores the master side in `master_fd`.
pid_t okk_pty_spawn(const char *path, char *const argv[], char *const envp[],
                    const char *cwd, unsigned short cols, unsigned short rows, int *master_fd);

/// Tell the terminal its new size. The kernel sends SIGWINCH to the foreground group.
int okk_pty_resize(int master_fd, unsigned short cols, unsigned short rows);

/// Current working directory of a process. Returns 0 on success.
int okk_proc_cwd(pid_t pid, char *buf, int len);

/// Short name of a process. Returns 0 on success.
int okk_proc_name(pid_t pid, char *buf, int len);

#endif
