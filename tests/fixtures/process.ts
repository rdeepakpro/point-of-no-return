export class ProcessProbe {
  up() {
    process.getBuiltinModule('node:child_process').execFileSync(process.execPath, ['--version']);
  }

  down() {
    if (process.env.MIGRATION_PARENT_SECRET !== undefined) throw new Error('Inherited parent secret');
  }
}
