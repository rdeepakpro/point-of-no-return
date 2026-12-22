export type Network = 'blocked' | 'unsandboxed';

export function launch(worker: string, bundle: string, direction: string, network: Network,
  platform: NodeJS.Platform = process.platform) {
  const args = [
    '--permission', '--max-old-space-size=128',
    `--allow-fs-read=${worker}`, `--allow-fs-read=${bundle}`,
    worker, bundle, direction,
  ];
  if (network === 'unsandboxed') return { command: process.execPath, args };
  const node = [process.execPath, ...args];
  if (platform === 'darwin') {
    return {
      command: '/usr/bin/sandbox-exec',
      args: ['-p', '(version 1)(allow default)(deny network*)', ...node],
    };
  }
  if (platform === 'linux') return { command: '/usr/bin/unshare', args: ['--net', '--', ...node] };
  throw new Error('Network isolation unavailable; refusing to launch migration');
}
