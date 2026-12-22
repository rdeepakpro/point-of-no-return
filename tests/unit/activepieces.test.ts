import { expect, it, vi } from 'vitest';
import {
  AIProviderName, ApEdition, ApEnvironment, AppSystemProp, DatabaseType, RoleType, TemplateStatus,
  apId, chunk, encryption, flowStructureUtil, isNil, isNotOneOfTheseEditions, system,
} from '../../targets/activepieces/shims.js';

it('selects the community, production and PGlite branches', () => {
  expect(system.get(AppSystemProp.DB_TYPE)).toBe(DatabaseType.PGLITE);
  expect(system.get(AppSystemProp.EDITION)).toBe('ce');
  expect(system.getEdition()).toBe(ApEdition.COMMUNITY);
  expect([ApEdition.ENTERPRISE, ApEdition.CLOUD]).toEqual(['ee', 'cloud']);
  expect(isNotOneOfTheseEditions(['cloud', 'ce'])).toBe(false);
  expect(isNotOneOfTheseEditions(['ee', 'cloud'])).toBe(true);
  expect(system.get(AppSystemProp.ENVIRONMENT)).toBe('prod');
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

it('rejects unknown settings, inherited properties and unimplemented application helpers', () => {
  const message = 'not provided by the rehearsal profile';
  expect(() => system.get('SECRET')).toThrow(message);
  for (const target of [system, system.globalLogger(), AppSystemProp, DatabaseType, ApEdition, ApEnvironment,
    TemplateStatus, RoleType, AIProviderName, flowStructureUtil, encryption]) {
    expect((): unknown => Reflect.get(target, 'unknown')).toThrow(message);
    expect((): unknown => Reflect.get(target, 'constructor')).toThrow(message);
  }
  expect(() => Object.values(RoleType)).toThrow(message);
});
