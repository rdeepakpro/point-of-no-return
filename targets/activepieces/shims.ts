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
      case AppSystemProp.ENVIRONMENT: return ApEnvironment.PRODUCTION;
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

export const TemplateStatus = unavailable('TemplateStatus');
export const RoleType = unavailable('RoleType');
export const AIProviderName = unavailable('AIProviderName');
export const flowStructureUtil = unavailable('flowStructureUtil');
export const encryption = unavailable('encryption');
