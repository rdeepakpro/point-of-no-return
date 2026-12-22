import type { Config } from './config.js';
import type { Sonar } from './ports.js';

interface Condition { status: string; metricKey: string; comparator: string; actualValue: string; errorThreshold: string }
const coverage = new Set(['coverage', 'line_coverage', 'branch_coverage']);
function metric(key: string) { return key.replace(/^new_/, ''); }
function describe(condition: Condition) {
  const { metricKey, actualValue, errorThreshold, comparator } = condition;
  const name = metric(metricKey).replaceAll('_', ' ') + (metricKey.startsWith('new_') ? ' on new code' : '');
  const unit = coverage.has(metric(metricKey)) || metricKey.endsWith('_density') ? '%' : '';
  const limit = comparator === 'LT' ? 'at least' : 'at most';
  return `${name} is ${actualValue}${unit}, needs ${limit} ${errorThreshold}${unit}`;
}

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
      const gate = await api<{ projectStatus: { conditions: Condition[] } }>(`qualitygates/project_status?projectKey=${project}&pullRequest=${number}`);
      const failed = gate.projectStatus.conditions.filter(condition => condition.status === 'ERROR');
      issues = result.issues.map(i => `${i.rule} line ${i.line}: ${i.message}`).join('\n');
      return { status, sha, issues, conditions: failed.map(describe).join('; '),
        coverageOnly: failed.length > 0 && failed.every(condition => coverage.has(metric(condition.metricKey))) };
    }
    return { status, sha, issues };
  };
}
