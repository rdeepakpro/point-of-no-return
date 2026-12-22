import { fork } from 'node:child_process';
import { rmSync } from 'node:fs';
import { once } from 'node:events';
import type { SandboxCommandResult, SandboxRunCommand } from '@future-agi/omega-core';
import { matches, started, type Owner } from './lock.js';
import { atomic, read } from './storage.js';

export type Execute = (cmd: SandboxRunCommand) => Promise<SandboxCommandResult>;
export function environment(command: string) {
  const env: NodeJS.ProcessEnv = { GIT_TERMINAL_PROMPT: '0', GH_PROMPT_DISABLED: '1' };
  const names = ['PATH', 'HOME', 'LANG', 'TMPDIR'];
  if (command === 'gh') names.push('GH_TOKEN', 'GITHUB_TOKEN');
  if (command === 'git') names.push('SSH_AUTH_SOCK');
  for (const name of names) if (process.env[name]) env[name] = process.env[name];
  return env;
}
function killGroup(pid: number) {
  try { process.kill(-pid, 'SIGKILL'); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
}
export function recoverChild(path: string, same = matches, stop = killGroup) {
  const owner = read<Owner | null>(path, null);
  const alive = owner && same(owner);
  if (alive) stop(owner.pid);
  if (owner) rmSync(path);
  return Boolean(alive);
}
export function supervise(path: string, stop: AbortSignal, identity = started): Execute {
  return async cmd => {
    const signal = AbortSignal.any(cmd.signal ? [stop, cmd.signal] : [stop]);
    signal.throwIfAborted();
    const guard = import.meta.url.endsWith('.ts') ? './guard.ts' : './guard.js';
    const child = fork(new URL(guard, import.meta.url), [], { detached: true, silent: true,
      cwd: cmd.cwd, env: environment(cmd.command), execArgv: [] });
    const pid = child.pid;
    if (!pid) throw new Error('Cannot start supervisor');
    const closed = once(child, 'close');
    let exitCode = 1, stdout = '', stderr = '', timedOut = false;
    const kill = () => killGroup(pid);
    const timer = setTimeout(() => { timedOut = true; kill(); }, cmd.timeoutMs ?? 120000);
    signal.addEventListener('abort', kill, { once: true });
    child.stdout?.setEncoding('utf8').on('data', (part: string) => { stdout += part; });
    child.stderr?.setEncoding('utf8').on('data', (part: string) => { stderr += part; });
    child.on('message', (code: number) => { exitCode = code; });
    child.stdin?.on('error', (error: NodeJS.ErrnoException) => { stderr += error.code; });
    try {
      atomic(path, { pid, start: identity(pid) });
      child.send({ command: cmd.command, args: cmd.args ?? [] });
      child.stdin?.end(cmd.stdin);
      await closed;
      return { stdout, stderr, timedOut, cancelled: signal.aborted, exitCode };
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', kill);
      if (child.connected) kill();
      rmSync(path, { force: true });
    }
  };
}
export async function checked(exec: Execute, command: string, args: string[], timeoutMs: number, stdin = '') {
  const result = await exec({ command, args, stdin, timeoutMs });
  if (result.exitCode || result.timedOut || result.cancelled) throw new Error(`${command} failed (${result.exitCode})`);
  return result.stdout.trimEnd();
}
