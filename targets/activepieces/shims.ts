function missing(name: string): never {
  throw new Error(`Unsupported: ${name} is not provided by the rehearsal profile`);
}

function strict<const T extends object>(name: string, values: T): T {
  return new Proxy(Object.freeze(values), {
    get(target, key) {
      if (!Object.hasOwn(target, key)) missing(`${name}.${String(key)}`);
      return target[key as keyof T];
    },
  });
}

export const AppSystemProp = strict('AppSystemProp', {
  DB_TYPE: 'DB_TYPE', EDITION: 'EDITION', ENVIRONMENT: 'ENVIRONMENT',
});
export const DatabaseType = strict('DatabaseType', { PGLITE: 'PGLITE' });
export const ApEdition = strict('ApEdition', { COMMUNITY: 'ce', ENTERPRISE: 'ee', CLOUD: 'cloud' });
export const ApEnvironment = strict('ApEnvironment', { PRODUCTION: 'prod', TESTING: 'test' });

const silent: (...args: unknown[]) => void = () => undefined;
const logger = strict('logger', { info: silent, warn: silent, error: silent, debug: silent });
export const system = strict('system', {
  get(setting: unknown) {
    switch (setting) {
      case AppSystemProp.DB_TYPE: return DatabaseType.PGLITE;
      case AppSystemProp.EDITION: return ApEdition.COMMUNITY;
      case AppSystemProp.ENVIRONMENT: return ApEnvironment.TESTING;
      default: return missing(`system.get(${String(setting)})`);
    }
  },
  getEdition: () => ApEdition.COMMUNITY,
  globalLogger: () => logger,
});

export function isNotOneOfTheseEditions(list: readonly string[]) {
  return !list.includes(system.getEdition());
}

let sequence = 0n;
export function apId() {
  return (++sequence).toString(36).padStart(21, '0');
}

export function isNil(value: unknown): value is null | undefined {
  return value === null || value === undefined;
}

export function chunk<T>(array: readonly T[], size: number): T[][] {
  if (!Number.isSafeInteger(size) || size <= 0) throw new RangeError('Expected a positive integer chunk size');
  const chunks: T[][] = [];
  for (let i = 0; i < array.length; i += size) chunks.push(array.slice(i, i + size));
  return chunks;
}

// Allow imports on unused paths, but never invent application data or behavior.
function unavailable(name: string) {
  return new Proxy({}, {
    get: (_, key) => missing(`${name}.${String(key)}`),
    ownKeys: () => missing(name),
  });
}

export const TemplateStatus = strict('TemplateStatus', { PUBLISHED: 'PUBLISHED', ARCHIVED: 'ARCHIVED' });
export const RoleType = strict('RoleType', { DEFAULT: 'DEFAULT', CUSTOM: 'CUSTOM' });
export const AIProviderName = strict('AIProviderName', { ACTIVEPIECES: 'activepieces' });
export const flowStructureUtil = new Proxy(() => missing('flowStructureUtil'), {
  get: (_, key) => () => missing(`flowStructureUtil.${String(key)}`),
});
export const ActionBase = unavailable('ActionBase');
export const tryCatch = () => missing('tryCatch');
export const sanitizeObjectForPostgresql = () => missing('sanitizeObjectForPostgresql');
export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const encryptUtils = strict('encryptUtils', {
  encryptObject: (value: unknown) => ({ rehearsalPlaintext: value }),
  decryptObject(value: unknown) {
    if (!isObject(value) || !Object.hasOwn(value, 'rehearsalPlaintext')) missing('decryptObject of external data');
    return value.rehearsalPlaintext;
  },
});

interface Runner { query(sql: string): Promise<unknown> }
interface IndexOptions {
  queryRunner: Runner;
  name: string;
  table: string;
  columns: string;
  unique?: boolean;
  where?: string;
}
const quote = (id: string) => `"${id.replaceAll('"', '""')}"`;
export const BACKGROUND_MIGRATIONS_TABLE = 'background_migrations';
export const migrationHelpers = strict('migrationHelpers', {
  withBackgroundMigrationLock<T>({ fn }: { fn: () => T }) { return fn(); },
  async createIndexConcurrently({ queryRunner, table, name, columns, unique, where }: IndexOptions) {
    await queryRunner.query(`CREATE ${unique ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS ${quote(name)} ` +
      `ON ${quote(table)} (${columns})${where ? ` WHERE ${where}` : ''}`);
  },
  async dropIndexConcurrently({ queryRunner, name }: Pick<IndexOptions, 'queryRunner' | 'name'>) {
    await queryRunner.query(`DROP INDEX IF EXISTS ${quote(name)}`);
  },
});

// Chaining only describes a schema. Never use it to validate or transform data.
function schema(): object {
  return new Proxy(() => schema(), {
    get: (_, key) => /parse|decode|encode|validate/i.test(String(key))
      ? () => missing(`zod.${String(key)}`) : schema(),
  });
}
export const z = schema();
export const DateOrString = schema();
