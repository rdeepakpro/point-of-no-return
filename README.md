# Point of No Return

> You have a rollback plan. Has anyone ever run it?

Rehearse TypeScript migration rollbacks against embedded PostgreSQL (PGlite), with and without synthetic data. The longer-term goal is an [Omega](https://github.com/future-agi/omega) crew that asks [Tirion](https://tirioncode.com) to repair broken rollbacks and gates repairs on rehearsal and SonarQube.

**Status:** Fixture-stage rehearsal engine and JSONL CLI. No third-party corpus has been validated, no real rollback failures confirmed, and no repair agents or reporting UI are included. See the [brief](docs/BRIEF.md) and [plan](docs/PLAN.md).

## Build and test

Use Node >=22.18.0. `npm run build` compiles the parent and bundles the standalone worker. `npm run typecheck`, `npm run lint`, `npm test` and `npm run coverage` do not start the sandbox. Run **`npm run test:sandbox` separately**, outside an existing sandbox, to build and exercise the real worker. It requires macOS `sandbox-exec` or Linux `unshare --net` with permission to create a network namespace. Isolation failures fail the tests; there is no automatic fallback.

`npm run coverage:all` builds and runs both suites, including real workers, with 90% line and 85% branch thresholds and LCOV in `coverage/lcov.info`. Run it only where network isolation works. Worker-free tests inject an executor and use our own migration classes, PGlite and simulated protocol streams.

## Rehearse

After building, on a host with network isolation:

```sh
npm run rehearse -- --migrations tests/fixtures/history --out history.jsonl
npm run rehearse -- --migrations tests/fixtures/migrations --out shim.jsonl \
  --from 1700000000002 --to 1700000000002 --profile tests/fixtures/shim.json
```

The first example intentionally exits **1**. Exit **0** requires every selected result to be SAFE; **2** means a fatal argument, discovery, setup or output error. Use a **new** output path in an existing directory. Each completed result is written as one JSON line and synced to disk. Evidence may contain database values and SQL errors: treat it as private.

With `--migrations`, direct `.ts` files need one unique 13-digit timestamp each. Bounds and skip keys are timestamps. For multiple folders or shared timestamps, use `--manifest` instead:

```json
{
  "root": "./checkout",
  "migrations": [
    { "name": "Outside1", "timestamp": 1, "excluded": "outside scope" },
    { "name": "First2", "timestamp": 2, "file": "initial/setup.ts" },
    { "name": "Second2", "timestamp": 2, "file": "later/change.ts" }
  ]
}
```

`root` is relative to the manifest unless absolute. Override it with `--root <dir>` from the working directory. Files must stay under this root, including through symlinks. `ee`, `node_modules`, `.git` and environment files are forbidden. Manifest timestamps override filenames; ties retain registration order. Unique class names identify results, inclusive bounds, skips and assumptions. Exclusions require a reason; no source is resolved or read. Like skips they report UNTESTED if selected and appear on every later result.

```sh
npm run rehearse -- --manifest tests/fixtures/ordered/manifest.json \
  --profile tests/fixtures/ordered/profile.json --from Check2 --to Last3 --out shard.jsonl
```

Split work at adjacent names using a separate output per process. Each shard replays prerequisites, so deterministic histories give the same evidence apart from timings. Both independent in-memory histories replay earlier `up` calls even before `--from`. Trials use rollback (including sequence-position restoration) or a disposable data-directory copy for `transaction = false`, transaction control and concurrent operations. Only `up` advances each history. A failed advancement blocks later trials for that history. Empty mode retains migration-created rows; it never adds synthetic rows.

### Target profile

Before each history the engine creates `public.migrations` and records each successful `up` (including between trial `up` and `down`). Only that engine-owned table is hidden from seeding and comparison. A same-named table supplied by setup remains application data.

`--profile file.json` accepts four optional fields. For example:

```json
{
  "imports": { "../helper.js": "./helper.ts" },
  "setup": "./setup.sql",
  "sources": { "./background/job": "jobs/job.ts" },
  "skip": { "First2": "Fixture omits a prerequisite" }
}
```

`setup` is reviewed SQL relative to the profile, executed once per database before replay. `imports` maps exact specifiers to reviewed shims relative to the profile. `sources` maps exact specifiers to target TypeScript files under the manifest root, subject to the same containment checks and import mappings. No application bootstrap or package resolution. Unmapped runtime imports are UNTESTED. Skip keys must exist in the history and have nonblank reasons. A skip omits baseline advancement and reports UNTESTED if selected. All subsequent lines include it in `assumptions`, even when the skip precedes `--from`.

### Reading the results

Version 1 includes `name` in manifest mode, `file`, `timestamp`, `network`, `assumptions`, `metadata`, `seeded`, `empty`, aggregate `verdict` and `durationMs`. Presence of `metadata.breaking` or `metadata.release` reports a field and its value, never a verdict input. If no instance ran, the parent can report simple declarations without evaluation (complex initializers as expression text, unavailable metadata as `null`). Each mode records method, elapsed time, unseeded tables, available before→up and before→down differences, and failures with phase, message and SQLSTATE when available.

- **SAFE**: observed schema and unordered row multisets return exactly in both modes.
- **BROKEN**: genuine rollback failure or a missing, extra or differently typed table, column or enum value.
- **LOSSY**: rows differ without a structural break. Evidence includes both schema and data differences, counts and the first mismatching sorted row. For unambiguous single-row changes, `restoredDefaults` identifies re-added columns whose changed value matches PostgreSQL’s recorded constant default.
- **DRIFT**: only other schema details differ, such as defaults, nullability, constraints or indexes.
- **POINT_OF_NO_RETURN**: conservative evidence of destructive `TRUNCATE` with no surviving user rows and unsuccessful restoration. A column drop alone is not proof.
- **UNTESTED**: incomplete evidence, including failed `up`, unsupported APIs, blocked baselines or touching an unseeded table. Inspect each mode independently; aggregate priority is UNTESTED, POINT_OF_NO_RETURN, BROKEN, LOSSY, DRIFT, SAFE. Exception: a genuine `down` failure in one mode beats UNTESTED in the other.

### Scope and isolation

The parent bundles with esbuild. Only the child imports a migration bundle. The QueryRunner subset is `hasTable`, `hasColumn` and `query` with JSON-compatible results. The child converts undefined to NULL, dates to ISO, nested arrays to PostgreSQL literals, buffers to bytea hex and plain objects to JSON. Non-finite numbers, functions, symbols and cycles are refused. Only scalars cross the parameter protocol. Like the Postgres driver, single UPDATE/DELETE returns `[rows, count]`; a parameterless multi-command result is `undefined`. A database query failure stops that direction; migration-side error recovery is not emulated.

Snapshots cover user tables, columns, types, defaults, indexes, constraints and enums, not arbitrary views, routines or other database objects. PostgreSQL text cells avoid JS numeric/date conversion during comparison. Snapshot limits are 100,000 rows per 32-table batch and 32 MiB of row text per snapshot. Seeding uses deterministic candidates including bytea, common time/UUID overrides, defaults and referenced keys. It retries dependent tables while progress is possible and uses NULL for unavailable nullable references; custom checks, types, cycles or volatile defaults may defeat it. Touch detection uses SQL references and observed differences, not full SQL dependency analysis. Dynamic SQL or indirect effects can evade it. Transaction-control detection deliberately favors extra copies. Runs are sequential, with two baseline databases and at most one temporary copy. Full-history runtime and memory on an 8 GB host are unverified.

The worker starts with an empty environment, a 128 MiB V8 old-space limit, a 30-second deadline (`deadlineMs`), Node permissions for reading just the worker and bundle, and OS network isolation. The explicit CLI flag `--allow-unsandboxed-network` bypasses only network isolation and records `network: 'unsandboxed'` in the result. **This is weaker than a container.** Node permissions are not a malicious-code security boundary. The deadline kills the child, not SQL already running in the parent; the heap limit does not bound total process or database memory. Never point the adapter at a production database or provide secrets. Use only our fixtures until the sandbox tests pass.

## Tools used

- **Tirion** wrote the project.
- **Claude Code** was used for research, the brief, repository setup and review.

## License

[MIT](LICENSE)
