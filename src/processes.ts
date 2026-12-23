// False when no process has this pid any more.
const signal = (pid: number, name: 'SIGKILL'): boolean => {
  try {
    return process.kill(pid, name);
  } catch {
    return false;
  }
};

export const endProcess = (pid: number): void => {
  signal(pid, 'SIGKILL');
};
