function refuse(label: string): never {
  throw new Error(`Unsupported: ${label} not provided by the rehearsal profile`);
}

function unsupported(label: string): object {
  return new Proxy(function unavailable() { refuse(label); }, {
    get: (_, key) => unsupported(`${label}.${String(key)}`),
  });
}

export const gt = unsupported('semver.gt');
export default unsupported('semver');
