import type { Config } from './config.js';
import type { GitHub, Pull } from './ports.js';
import { checked, type Execute } from './process.js';

interface View { isCrossRepository: boolean; number: number; headRefOid: string; state: string; mergeCommit?: { oid: string } }
export function github(c: Config, exec: Execute): GitHub {
  const gh = (...args: string[]) => checked(exec, 'gh', ['pr', ...args, '--repo', c.fork], c.timeouts.command);
  async function find(branch: string): Promise<Pull | undefined> {
    const rows = JSON.parse(await gh('list', '--head', branch, '--state', 'all', '--json', 'number,headRefOid,state,mergeCommit,isCrossRepository')) as View[];
    if (rows.length > 1) throw new Error('Ambiguous pull request');
    const row = rows[0];
    if (!row) return undefined;
    if (row.isCrossRepository) throw new Error('Foreign head repository');
    const pull: Pull = { number: row.number, head: row.headRefOid, state: row.state };
    if (row.state === 'MERGED' && row.mergeCommit) pull.merged = row.mergeCommit.oid;
    return pull;
  }
  return { find,
    async open(branch, body) {
      await gh('create', '--head', branch, '--title', body.split('\n')[0] ?? 'Repair rollback', '--body', body);
      const pull = await find(branch);
      if (!pull) throw new Error('Cannot confirm pull request');
      return pull.number;
    },
    async update(number, body) {
      await gh('edit', String(number), '--title', body.split('\n')[0] ?? 'Repair rollback', '--body', body);
    },
    async merge(number, sha) {
      await gh('merge', String(number), '--merge', '--match-head-commit', sha, '--author-email', c.identity.email);
      const row = JSON.parse(await gh('view', String(number), '--json', 'state,mergeCommit')) as View;
      if (row.state !== 'MERGED' || !row.mergeCommit) throw new Error('Merge not confirmed');
      return row.mergeCommit.oid;
    } };
}
