function refuse(name: string): never {
  throw new Error(`Unsupported: crypto.${name} not provided by the rehearsal profile`);
}

export const randomBytes = () => refuse('randomBytes');
export const randomUUID = () => refuse('randomUUID');
export const createHash = () => refuse('createHash');
