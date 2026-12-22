import { spawn } from 'node:child_process';

// This detached group leader gets EOF on its private IPC pipe even on SIGKILL of the crew.
process.once('disconnect', () => process.kill(-process.pid, 'SIGKILL'));
process.once('message', ({ command, args }: { command: string; args: string[] }) => {
  const child = spawn(command, args, { stdio: 'inherit' });
  child.on('error', error => console.error(error.name));
  child.once('close', code => {
    // Send the exit code before sweeping descendants that inherited the pipes.
    process.send?.(code ?? 1, () => process.kill(-process.pid, 'SIGKILL'));
  });
});
