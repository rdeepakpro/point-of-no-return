import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Config } from './config.js';
import { description } from './landing.js';
import type { Checkout, Item, Job } from './ports.js';
import { checked, type Execute } from './process.js';

export const database = 'packages/server/api/src/app/database';
const patterns = [`/${database}/migration/postgres/`, `/${database}/migration/common/`, `/${database}/postgres-connection.ts`, '!**/ee/', '!**/ee/**'].join('\n');
export class Git implements Checkout {
  readonly repo: string;
  private readonly edit: string;
  private readonly remoteUrl: string;
  constructor(private readonly c: Config, private readonly exec: Execute, readonly dir: string) {
    this.repo = resolve(dir, 'history');
    this.edit = resolve(dir, 'repair');
    this.remoteUrl = `https://github.com/${c.fork}.git`;
  }
  private run(path: string, args: string[], stdin = '') {
    return checked(this.exec, 'git', ['-C', path, '-c', 'core.hooksPath=/dev/null', ...args], this.c.timeouts.command, stdin);
  }
  git(...args: string[]) { return this.run(this.repo, args); }
  private async sparse(path: string) {
    await this.run(path, ['sparse-checkout', 'set', '--no-cone', '--stdin'], patterns + '\n');
  }
  async init() {
    mkdirSync(this.dir, { recursive: true });
    if (!existsSync(this.repo)) {
      const stage = this.repo + '.new';
      rmSync(stage, { recursive: true, force: true });
      await this.run(this.dir, ['clone', '--filter=blob:none', '--no-checkout', this.remoteUrl, stage]);
      renameSync(stage, this.repo);
    }
    // The run lock is held and the recorded group has been reaped. Only this crew uses this clone.
    const metadata = this.repo + '/.git';
    for (const file of readdirSync(metadata, { recursive: true, withFileTypes: true })) {
      if (file.isFile() && file.name.endsWith('.lock')) rmSync(resolve(file.parentPath, file.name));
    }
    if (await this.git('remote', 'get-url', 'origin') !== this.remoteUrl) throw new Error('Wrong fork');
    await this.sparse(this.repo);
    await this.discardRepair();
    const pin = await this.git('rev-parse', '--verify', `${this.c.base}^{commit}`);
    // A kill during candidate construction may have left the private index staged.
    await this.git('reset', '--hard', 'HEAD');
    return pin;
  }
  async upstream() {
    await this.git('fetch', '--filter=blob:none', '--no-tags', `https://github.com/${this.c.upstream}.git`, 'HEAD');
    return this.git('rev-parse', 'FETCH_HEAD');
  }
  async checkout(ref: string) {
    if (!/^[a-f0-9]{40}$/.test(ref)) throw new Error('Invalid revision');
    const result = await this.exec({ command: 'git', args: ['-C', this.repo, 'cat-file', '-e', ref] });
    if (result.exitCode) await this.git('fetch', '--filter=blob:none', this.remoteUrl, ref);
    await this.git('checkout', '--detach', '--quiet', ref);
    return this.repo;
  }
  async source(item: Item) {
    const result = await this.exec({ command: 'git', args: ['-C', this.repo, 'show', `${item.base}:${item.file}`] });
    if (result.exitCode) throw new Error('Cannot read original');
    return result.stdout;
  }
  private async discardRepair() {
    rmSync(this.edit, { recursive: true, force: true });
    await this.git('worktree', 'prune', '--expire', 'now');
  }
  async prepare(job: Job) {
    await this.discardRepair();
    await this.git('worktree', 'add', '--detach', '--no-checkout', this.edit, job.base);
    await this.sparse(this.edit);
    await this.run(this.edit, ['reset', '--hard', job.base]);
    return this.edit;
  }
  async changes(job: Job) {
    const status = await this.run(this.edit, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored']);
    const files = status.split('\0').filter(Boolean).map(line => line.slice(3));
    const path = resolve(this.edit, job.file);
    const before = await this.source(job);
    if (!existsSync(path) || !lstatSync(path).isFile() || await this.run(this.edit, ['rev-parse', 'HEAD']) !== job.base) {
      return { before, after: '', files: [] };
    }
    return { before, after: readFileSync(path, 'utf8'), files };
  }
  async candidate(job: Job) {
    if (!job.change) throw new Error('No change');
    // Construct a tree in the private index, never stage the Mender's worktree.
    await this.checkout(job.base);
    const blob = await this.run(this.repo, ['hash-object', '-w', '--stdin'], job.change.after);
    await this.git('update-index', '--add', '--cacheinfo', `100644,${blob},${job.file}`);
    const tree = await this.git('write-tree');
    await this.git('reset', 'HEAD', '--', job.file);
    const parent = job.pr ? await this.git('rev-parse', `refs/heads/${job.branch}`) : job.base;
    // The process allowlist also excludes inherited GIT_AUTHOR_* and GIT_COMMITTER_*.
    const { name, email } = this.c.identity;
    const sha = await this.git('-c', `user.name=${name}`, '-c', `user.email=${email}`, 'commit-tree', tree, '-p', parent, '-m', job.after ? description(job) : `Preview rollback of ${job.name}`);
    if (await this.git('diff', '--name-only', job.base, sha) !== job.file) throw new Error('Unexpected tree');
    return sha;
  }
  async committed(job: Job, key: string) {
    const branch = await this.git('branch', '--list', job.branch, '--format=%(objectname)');
    if (branch && branch === job.sha && (await this.git('log', '-1', '--format=%B', branch)).split('\n').includes(`Night-Key: ${key}`)) return branch;
    return undefined;
  }
  async commit(job: Job) {
    if (!job.sha) throw new Error('Missing candidate');
    await this.git('update-ref', `refs/heads/${job.branch}`, job.sha);
    return job.sha;
  }
  async remote(branch: string) {
    return (await this.git('ls-remote', this.remoteUrl, `refs/heads/${branch}`)).split('\t')[0] ?? '';
  }
  async push(branch: string, sha: string, job: Job) {
    const emails = await this.git('log', '--format=%ae%n%ce', `${job.base}..${sha}`);
    if (emails.split('\n').some(email => email !== this.c.identity.email)) throw new Error('Unexpected commit identity');
    await this.git('fetch', '--filter=blob:none', this.remoteUrl, 'HEAD');
    const fork = await this.git('rev-parse', 'FETCH_HEAD');
    // Do not publish unrelated upstream commits or a branch with a wider PR diff.
    await this.git('merge-base', '--is-ancestor', job.base, fork);
    const diff = await this.git('diff', '--name-only', `${fork}...${sha}`);
    if (diff !== job.file || await this.git('diff', '--name-only', job.base, fork, '--', job.file)) {
      throw new Error('Fork needs synchronization');
    }
    await this.git('push', this.remoteUrl, `${sha}:refs/heads/${branch}`);
    return true;
  }
}
