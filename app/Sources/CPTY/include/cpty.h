#ifndef OKK_CPTY_H
#define OKK_CPTY_H
#include <sys/types.h>

/// Fork a child on a new pseudo-terminal and exec `path` with `argv` and `envp` in `cwd`.
/// Returns the child pid (or -1) and stores the master side in `master_fd`. A terminal or a
/// process the system refuses is asked for again, a few times. `refused` gets the `errno` of
/// the last refusal, also when asking again then worked, and 0 when there was none.
pid_t okk_pty_spawn(const char *path, char *const argv[], char *const envp[],
                    const char *cwd, unsigned short cols, unsigned short rows, int *master_fd, int *refused);

/// Tell the terminal its new size. The kernel sends SIGWINCH to the foreground group.
int okk_pty_resize(int master_fd, unsigned short cols, unsigned short rows);

/// Current working directory of a process. Returns 0 on success.
int okk_proc_cwd(pid_t pid, char *buf, int len);

/// Short name of a process. Returns 0 on success.
int okk_proc_name(pid_t pid, char *buf, int len);

/// Processor time a process has used since it started, in milliseconds, or -1 if it cannot be
/// read. Works for the person's own processes. For measurements only.
double okk_proc_cpu_ms(pid_t pid);

#endif
