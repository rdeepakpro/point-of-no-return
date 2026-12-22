export class Access {
  up() {
    process.getBuiltinModule('node:fs').readFileSync(process.execPath);
  }

  down() {
    process.getBuiltinModule('node:fs').writeFileSync('forbidden.txt', 'probe');
  }
}
