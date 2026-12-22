function unavailable(): never {
  throw new Error('Unsupported: default function not provided by the rehearsal profile');
}

export default new Proxy(unavailable, { get: () => unavailable });
