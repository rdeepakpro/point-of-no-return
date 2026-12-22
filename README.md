# Point of No Return

> You have a rollback plan. Has anyone ever run it?

An overnight crew of agents that rehearses database rollbacks on seeded data, has [Tirion](https://tirioncode.com) repair the broken ones, and merges a repair only after the rehearsal and the SonarQube quality gate both pass. The agents run on [Omega](https://github.com/future-agi/omega).

**Status:** under construction for the [WeMakeDevs Night Shift hackathon](https://www.wemakedevs.org/hackathons/nightshift), December 17-23, 2026. The fixture spike covers discovery, a worker and a PGlite query adapter. The rehearsal engine and CLI are not built yet. See the [brief](docs/BRIEF.md) and [plan](docs/PLAN.md).

## Fixture spike

Use Node >=22.18.0. `npm run build` compiles the parent and bundles the standalone worker. `npm run typecheck`, `npm run lint`, `npm test` and `npm run coverage` do not start the sandbox. Run **`npm run test:sandbox` separately**, outside an existing sandbox, to build and exercise the real worker. It requires macOS `sandbox-exec` or Linux `unshare --net` with permission to create a network namespace. Isolation failures fail the tests; there is no automatic fallback.

`discover(directory)` orders direct TypeScript files by a single 13-digit timestamp. Pass a discovered file to `runMigration(db, file, 'up' | 'down', options)` with a disposable, in-memory PGlite owned by the caller. `options.dependencies` lists individually approved local TypeScript files. The parent bundles source with esbuild without evaluating it. Only the child imports the bundle and constructs the exported class. Only `query(sql, positionalParameters)` with JSON scalar parameters and JSON-compatible rows is supported. A completed call reports the migration's transaction preference, not a safety verdict. No transaction or copy is created at this stage.

The worker starts with an empty environment, a 128 MiB V8 old-space limit, a 30-second deadline (`deadlineMs`), Node permissions for reading just the worker and bundle, and OS network isolation. The explicit API option `networkOverride: '--allow-unsandboxed-network'` bypasses only network isolation and records `network: 'unsandboxed'` in the result. **This is weaker than a container.** Node permissions are not a malicious-code security boundary. The deadline kills the child, not SQL already running in the parent; the heap limit does not bound total process or database memory. Never point the adapter at a production database or provide secrets. Use only our fixtures until the sandbox tests pass.

## Tools used

- **Tirion** is the main tool for building this project.
- **Claude Code** was used for research, the brief, repository setup and review.

## License

[MIT](LICENSE)
