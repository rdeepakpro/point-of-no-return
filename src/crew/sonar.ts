import type { Config } from './config.js';
import type { Sonar } from './ports.js';

export function sonar(c: Config, signal: AbortSignal, get = fetch): Sonar {
  async function api<T>(path: string) {
    const response = await get(c.sonar.host + '/api/' + path, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
    if (!response.ok) throw new Error('SonarQube unavailable');
    return await response.json() as T;
  }
  return async number => {
    const { project } = c.sonar;
    type Analysis = { key: string; status?: { qualityGateStatus?: string }; commit?: { sha?: string } };
    const list = await api<{ pullRequests: Analysis[] }>('project_pull_requests/list?project=' + project);
    const row = list.pullRequests.find(r => r.key === String(number));
    const status = row?.status?.qualityGateStatus ?? 'PENDING';
    const sha = row?.commit?.sha ?? '';
    let issues = '';
    if (status === 'ERROR') {
      const result = await api<{ issues: { rule: string; message: string; line: number }[] }>(`issues/search?componentKeys=${project}&pullRequest=${number}&resolved=false`);
      issues = result.issues.map(i => `${i.rule} line ${i.line}: ${i.message}`).join('\n');
    }
    return { status, sha, issues };
  };
}
