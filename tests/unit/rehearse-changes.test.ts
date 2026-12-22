import { expect, it, vi } from 'vitest';
import { rehearseChanges } from '../../src/ci/rehearse-changes.js';

const git = vi.hoisted(() => vi.fn(() => Promise.reject(new Error('stop before writing'))));
vi.mock('node:child_process', () => ({ execFile: Object.assign(vi.fn(), { [Symbol.for('nodejs.util.promisify.custom')]: git }) }));
vi.mock('../../src/cli.js', () => ({ cli: vi.fn() }));

const sha = 'f'.repeat(40);
const args = ['--root', 'fork with spaces', '--out', 'out'];
it.each(['HEAD', '-q', 'a'.repeat(39), 'g'.repeat(40), `${sha};echo`])('rejects invalid revisions: %s', async bad => {
  await expect(rehearseChanges([...args, `--head=${bad}`])).rejects.toThrow('40 hex');
  await expect(rehearseChanges([...args, '--head', sha, `--base=${bad}`])).rejects.toThrow('40 hex');
  expect(git).not.toHaveBeenCalled();
});

it('uses an argument array with a three-dot range and only the two migration folders', async () => {
  const base = 'A'.repeat(40), prefix = 'packages/server/api/src/app/database/migration/';
  await expect(rehearseChanges([...args, '--head', sha, '--base', base])).rejects.toThrow('stop before writing');
  expect(git).toHaveBeenCalledWith('git', ['diff', '--name-only', '--no-renames', '-z', `${base}...${sha}`, '--',
    prefix + 'postgres/', prefix + 'common/'], { cwd: 'fork with spaces' });
});
