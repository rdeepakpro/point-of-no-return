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

Direct `.ts` files need one unique 13-digit timestamp each. Bounds are inclusive timestamps, not positions. Both independent in-memory histories replay earlier `up` calls even before `--from`. Trials use rollback (including sequence-position restoration) or a disposable data-directory copy for `transaction = false`, transaction control and concurrent operations. Only `up` advances each history. A failed advancement blocks later trials for that history. Empty mode retains migration-created rows; it never adds synthetic rows.

### Target profile

`--profile file.json` accepts two optional maps. For example:

```json
{
  "imports": { "../helper.js": "./helper.ts" },
  "skip": { "1800000000003": "Fixture omits index removal" }
}
```

Import specifiers match exactly. Shim paths are relative to the profile; use only small, reviewed TypeScript files. No application bootstrap or package resolution. Unmapped runtime imports are UNTESTED. Skip keys must exist in the directory and have nonblank reasons. A skip omits baseline advancement and reports UNTESTED if selected. All subsequent lines include it in `assumptions`, even when the skip precedes `--from`.

### Reading the results

Version 1 includes `file`, `timestamp`, `network`, `assumptions`, `metadata`, `seeded`, `empty`, aggregate `verdict` and `durationMs`. Presence of `metadata.breaking` or `metadata.release` reports a field and its value, never a verdict input. If no instance ran, the parent can report simple declarations without evaluation (complex initializers as expression text, unavailable metadata as `null`). Each mode records method, elapsed time, unseeded tables, available before→up and before→down differences, and failures with phase, message and SQLSTATE when available.

- **SAFE**: observed schema and unordered row multisets return exactly in both modes.
- **BROKEN**: genuine rollback SQL error, explicit rollback exception or schema mismatch.
- **LOSSY**: schema restored but rows differ. Differences include counts and the first mismatching sorted row.
- **POINT_OF_NO_RETURN**: conservative evidence of destructive `TRUNCATE` with no surviving user rows and unsuccessful restoration. A column drop alone is not proof.
- **UNTESTED**: incomplete evidence, including failed `up`, unsupported APIs, blocked baselines or touching an unseeded table. Inspect each mode independently; aggregate priority is UNTESTED, POINT_OF_NO_RETURN, BROKEN, LOSSY, SAFE.

### Scope and isolation

The parent bundles with esbuild. Only the child imports a migration bundle. The QueryRunner subset is `hasTable`, `hasColumn` and `query` with JSON scalar parameters and JSON-compatible results. Like the Postgres driver, single UPDATE/DELETE returns `[rows, count]`; a parameterless multi-command result is `undefined`. A database query failure stops that direction; migration-side error recovery is not emulated.

Snapshots cover user tables, columns, types, defaults, indexes, constraints and enums, not arbitrary views, routines or other database objects. PostgreSQL text cells avoid JS numeric/date conversion during comparison. Snapshot limits are 100,000 rows per 32-table batch and 32 MiB of row text per snapshot. Seeding uses deterministic candidates, common time/UUID overrides, defaults and referenced keys; custom checks, types, cycles or volatile defaults may defeat it. Touch detection uses SQL references and observed differences, not full SQL dependency analysis. Dynamic SQL or indirect effects can evade it. Transaction-control detection deliberately favors extra copies. Runs are sequential, with two baseline databases and at most one temporary copy. Full-history runtime and memory on an 8 GB host are unverified.

The worker starts with an empty environment, a 128 MiB V8 old-space limit, a 30-second deadline (`deadlineMs`), Node permissions for reading just the worker and bundle, and OS network isolation. The explicit CLI flag `--allow-unsandboxed-network` bypasses only network isolation and records `network: 'unsandboxed'` in the result. **This is weaker than a container.** Node permissions are not a malicious-code security boundary. The deadline kills the child, not SQL already running in the parent; the heap limit does not bound total process or database memory. Never point the adapter at a production database or provide secrets. Use only our fixtures until the sandbox tests pass.

## Tools used

- **Tirion** wrote the project.
- **Claude Code** was used for research, the brief, repository setup and review.

## License

[MIT](LICENSE)
