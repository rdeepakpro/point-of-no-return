import { expect, it, vi } from 'vitest';
import { insertScheduleFromFlowsMigration } from '../../targets/activepieces/schedules.js';
import {
  AIProviderName, ApEdition, ApEnvironment, AppSystemProp, DatabaseType, RoleType, TemplateStatus,
  ActionBase, apId, chunk, encryptUtils, migrationHelpers, flowStructureUtil, isNil, isNotOneOfTheseEditions, isObject,
  sanitizeObjectForPostgresql, system,
} from '../../targets/activepieces/shims.js';

it('only skips schedule copying when no flows are enabled', async () => {
  const query = vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'flow-1' }]);
  const copy = () => insertScheduleFromFlowsMigration({ query }, system.globalLogger());
  await expect(copy()).resolves.toBeUndefined();
  await expect(copy()).rejects.toThrow('Unsupported: insertScheduleFromFlowsMigration');
  const sql = `SELECT "id" FROM "flow" WHERE "status" = 'ENABLED'`;
  expect(query.mock.calls).toEqual([[sql], [sql]]);
});

it('keeps raw index expressions and direction while quoting table and index names', async () => {
  const query = vi.fn().mockResolvedValue([]);
  await migrationHelpers.createIndexConcurrently({ queryRunner: { query }, table: 'flow', name: 'idx"desc',
    columns: '"projectId", "created" DESC', unique: true, where: 'active' });
  expect(query).toHaveBeenCalledWith('CREATE UNIQUE INDEX IF NOT EXISTS "idx""desc" ON "flow" ("projectId", "created" DESC) WHERE active');
});

it('selects the community, testing and PGlite branches', () => {
  expect(system.get(AppSystemProp.DB_TYPE)).toBe(DatabaseType.PGLITE);
  expect(system.get(AppSystemProp.EDITION)).toBe('ce');
  expect(system.getEdition()).toBe(ApEdition.COMMUNITY);
  expect([ApEdition.ENTERPRISE, ApEdition.CLOUD]).toEqual(['ee', 'cloud']);
  expect(isNotOneOfTheseEditions(['cloud', 'ce'])).toBe(false);
  expect(isNotOneOfTheseEditions(['ee', 'cloud'])).toBe(true);
  expect(system.get(AppSystemProp.ENVIRONMENT)).toBe('test');
  expect(ApEnvironment.PRODUCTION).toBe('prod');
  expect(ApEnvironment.TESTING).toBe('test');
});

it('keeps all logger methods off the worker protocol stream', () => {
  const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  try {
    const log = system.globalLogger();
    log.info('info');
    log.warn('warning');
    log.error(new Error('error'));
    log.debug({}, 'debug');
    expect(write).not.toHaveBeenCalled();
  } finally {
    write.mockRestore();
  }
});

it('generates repeatable 21-character IDs and handles nil and partial chunks', () => {
  expect([apId(), apId()]).toEqual(['1'.padStart(21, '0'), '2'.padStart(21, '0')]);
  expect([null, undefined, 0, false, '', NaN].map(isNil)).toEqual([true, true, false, false, false, false]);
  expect(chunk([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
  expect(chunk([], 1)).toEqual([]);
  for (const size of [0, -1, 1.5, NaN]) expect(() => chunk([], size)).toThrow(RangeError);
});

it('round-trips only its own envelopes and refuses unavailable transformations', () => {
  const value = { foo: ['secret', null] };
  const stored: unknown = JSON.parse(JSON.stringify(encryptUtils.encryptObject(value)));
  expect(encryptUtils.decryptObject(stored)).toEqual(value);
  expect(() => encryptUtils.decryptObject(value)).toThrow('Unsupported');
  expect([{}, [], null, false].map(isObject)).toEqual([true, false, false, false]);
  const method = Reflect.get(flowStructureUtil, 'run') as () => unknown;
  expect(method).toThrow('Unsupported');
  expect(sanitizeObjectForPostgresql).toThrow('Unsupported');
});

it('rejects unknown settings, inherited properties and unimplemented application helpers', () => {
  const message = 'not provided by the rehearsal profile';
  expect(() => system.get('SECRET')).toThrow(message);
  for (const target of [system, system.globalLogger(), AppSystemProp, DatabaseType, ApEdition, ApEnvironment,
    TemplateStatus, RoleType, AIProviderName, ActionBase]) {
    expect((): unknown => Reflect.get(target, 'unknown')).toThrow(message);
    expect((): unknown => Reflect.get(target, 'constructor')).toThrow(message);
  }
  expect(Object.values(RoleType)).toEqual(['DEFAULT', 'CUSTOM']);
  expect(Object.values(TemplateStatus)).toEqual(['PUBLISHED', 'ARCHIVED']);
  expect(AIProviderName.ACTIVEPIECES).toBe('activepieces');
});
