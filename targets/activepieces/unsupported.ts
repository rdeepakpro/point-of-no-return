function refuse(label: string): never {
  throw new Error(`Unsupported: ${label} not provided by the rehearsal profile`);
}

function unsupported(label: string): object {
  return new Proxy(function unavailable() { refuse(label); }, {
    get: (_, key) => unsupported(`${label}.${String(key)}`),
  });
}

export const gt = unsupported('semver.gt');
export const randomBytes = unsupported('crypto.randomBytes');
export const randomUUID = unsupported('crypto.randomUUID');
export const createHash = unsupported('crypto.createHash');
export const sqliteConnection = unsupported('sqliteConnection');
export const createSqliteConnection = unsupported('createSqliteConnection');
export const createSqliteDataSource = unsupported('createSqliteDataSource');
export const getSqliteConnection = unsupported('getSqliteConnection');
export const getSqliteDataSource = unsupported('getSqliteDataSource');
export const AddTriggerSqlite = unsupported('AddTriggerSqlite');
export const AddTriggerSqlite1754477404726 = unsupported('AddTriggerSqlite1754477404726');
export default unsupported('profile module');
