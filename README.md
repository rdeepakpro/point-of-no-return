# Point of No Return

> You have a rollback plan. Has anyone ever run it?

Rehearse TypeScript migration rollbacks against embedded PostgreSQL (PGlite), with and without synthetic data. The [Omega](https://github.com/future-agi/omega) night crew asks [Tirion](https://tirioncode.com) to repair failing `down` methods on a fork. It never treats a successful SQL statement as proof that the data came back.

## The official night

[`runs/night-1`](runs/night-1) is one uninterrupted run, 22 December 2026, 2:32 PM to 8:35 PM Pacific: 6 h 2 min. Nobody stepped in until we stopped it. Check the hash chain with `npm ci && npm run build && npm run night:verify -- --run night-1`.

| | |
|---|---|
| Rollbacks rehearsed | 468 |
| Safe | 345 |
| Crash, lose data or drift | 84 (27 broken, 53 lossy, 4 drift) |
| Could not be tested | 39 |
| Repaired and merged, after SonarQube passed | 16 (4 complete, 12 partial) |
| Repaired, but SonarQube never reported | 8, so not merged |
| Cannot be fully undone | 42 |

- **A good catch.** `SwitchToRouter` passed our own rehearsal, because the repair only logged a warning and did nothing. The Inspector read it and rejected it three times.
- **A good refusal.** On [17 migrations](runs/night-1/refusals.md) Tirion changed nothing, three times each, because the data was already gone. The crew logged that as a failed attempt. It should have had a name for it.
- **What went wrong.** The model limit kept the crew waiting for about three and a half of the six hours. After 3:41 PM, GitHub stopped starting scans on the fork, so nothing more could merge.
- **Pull the plug.** [`runs/landing-1`](runs/landing-1) is a live run killed with `kill -9` in the middle of a repair at 1:35 PM. [`runs/plug-film`](runs/plug-film) is the dry run in the video. Look for `workflow_resume`.
- [The morning page](runs/night-1/morning.html) is the report, made to be read over coffee.

## Pull the plug — no accounts or keys

With Node ≥22.18, run `npm ci`, then **`npm run demo:plug`**. It takes about a minute and a half on an M-series MacBook with 8 GB of memory, longer on a busy one. No build or service login is needed. The test runs independent nights concurrently in temporary directories. Each uses the real Omega workflow, agents, tools, subagent runner, journal and checkpoints, with fake commands, repository, rehearsal, clock, process identities and services. It sends SIGKILL at successive steps and after external effects but before acknowledgement, then starts a fresh Node process on the same directory. The test checks the hash chain, resume event, finished steps and file-backed counts: exactly one push, one PR and one merge per night. Only unfinished, unacknowledged computation can run again.

## Night crew

The [crew design](docs/CREW.md) takes precedence over the [brief](docs/BRIEF.md). The Rehearser scans the pinned Activepieces history in one ordered replay. Released BROKEN migrations go first, followed by other BROKEN, LOSSY and DRIFT, newest first in each tier. Surveyor diagnoses the source and synthetic evidence; Mender edits an isolated sparse worktree. Code checks a single changed file and compares all bytes outside the TypeScript `down` body. `check_diff` compares SonarJS recommended findings in memory with the TypeScript parser, excluding rules that need type information. New findings go back to the Mender. A SAFE candidate or a proven partial repair of a BROKEN migration can reach the Inspector. LOSSY and DRIFT must reach SAFE; an already partial LOSSY rollback gets a diagnosis but no edit. Diff, rehearsal, review and SonarQube share a budget of two returns. Landing polls between jobs, requires OK on the exact PR head, merges with a head match, then rehearses the merged revision. A late or stale gate leaves the PR open. A failed post-merge rehearsal is reported, not automatically reverted.

### Running a real night

Build first. Use a dedicated POSIX host with a working rehearsal isolation mechanism, `ps`, a configured Git author and fork credentials, `gh` authenticated for the fork, and a working Tirion login. The public SonarQube US project must already analyze PRs. Review `crew.config.json` before starting. The host must be able to resolve the brief's abbreviated pin `43b27a2` unambiguously. The run records the resolved full commit. The checkout lives in `.worktrees/<id>/`; leave it and `runs/<id>/` intact for recovery.

```sh
npm run build
npm run night -- --run trial --limit 1 --dry-run
npm run night:status
npm run night:verify
npm run night:report
```

`--dry-run` still clones, rehearses, uses model quota and creates local commits. It never pushes, opens or merges. For publication use a **different** ID without that flag. `--limit N` counts repair items, not prerequisite migrations. `--until <ISO time>` shortens the configured wall clock. Without a limit, idle time is spent polling upstream HEAD for new or changed migrations. Ctrl+C records an interruption. After a power loss or kill rerun the same command and ID; do not change the base or dry-run mode. The other commands default to the latest ID and also accept `-- --run <id>`.

`runs/<id>/events.jsonl` is the synced source of truth. `night-shift.log` is the readable projection; `report.json` and `report.md` summarize facts, including incomplete and irreversible work. Clerk prose with unrecognized numbers is discarded. Verification checks sequence and SHA-256 linkage and reports gaps and the longest uninterrupted interval. A partial final line is archived in `torn.log` on recovery. This detects accidental damage or later edits, **not** a full rewrite or removal of a complete suffix. Keep private journals, checkpoints, worktrees and engine evidence confidential: they can contain source, model answers and synthetic row contents. Never supply production data or secrets.

**Limits:** The first Activepieces trial observed a repaired crash with a row still missing. That is not proof of a successful landing; live publication and analysis must still be verified. The demo proves recovery against fakes, not distributed exactly-once delivery if a remote service loses or delays acknowledgements. A killed scan can replay its unfinished batch. Replaying prerequisites for one migration can take about a minute. Patrol uses the reviewed manifest plus discoverable timestamped migration classes; changes to registration order, removed files, imports or the target's application behavior may require a human profile update. The fork must contain the relevant upstream base before publication. Unseeded tables, unsupported operations and excluded registrations are not proof of safety. Model refusals, limits, exhausted retries and quarantine remain visible in the log. Token totals depend on Tirion's completion lines.

## Build and test

Use Node >=22.18.0. `npm run build` compiles the parent and bundles the standalone worker. `npm run typecheck`, `npm run lint`, `npm test` and `npm run coverage` do not start the sandbox. Run **`npm run test:sandbox` separately**, outside an existing sandbox, to build and exercise the real worker. It requires macOS `sandbox-exec` or Linux `unshare --net` with permission to create a network namespace. Isolation failures fail the tests; there is no automatic fallback.

`npm run coverage:all` builds and runs both suites, including real workers, with 90% line and 85% branch thresholds and LCOV in `coverage/lcov.info`. Run it only where network isolation works. Worker-free tests inject an executor and use our own migration classes, PGlite and simulated protocol streams.

## Rehearse

Add `--coverage <new lcov file>` to measure the selected migrations. Coverage means **lines executed by the rehearsal**, not hand-written tests. The report combines `up` and `down` in both modes, not baseline replays or imported helpers. Source paths are relative to the manifest root (`--root`), or the working directory with `--migrations`.

For Activepieces CI, `npm run rehearse:changes -- --root <checkout> --base <base-sha> --head <head-sha> --out <dir>` produces `lcov.info` and `results.jsonl`. Use full commit SHAs; an empty base replays the whole history without failing on historical verdicts.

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

Each mode also records `recovery.kind` and `recovery.lost` (table, optional columns and row count). These are separate from verdicts. The morning report counts verified merges separately:

- **Full repair**: SAFE in both modes.
- **Partial repair**: BROKEN becomes LOSSY. Both modes finish and the full snapshots prove that only dropped tables or columns lost data. Removed tables stay empty; removed columns contain nulls or their original literal default. Only a removed column's NOT NULL requirement may be relaxed. The report names the remaining loss; it never adds a partial repair to SAFE.
- **No repair**: missing proof or a failed check cannot authorize publication. A failed post-merge check is reported separately.

Rehearsal verdicts:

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

- **Tirion** wrote the rehearsal engine, the night crew and their tests (`src/`, `tests/`, `targets/`). During a night, it also writes every repair.
- **Omega** runs the crew: the workflow, its journal and the Surveyor, Inspector and Clerk agents.
- **SonarQube Cloud** checks every pull request here and on the fork, with the default gate.
- **Claude Code** planned, reviewed and tested the project, and helped with research, the brief and repository setup. It also designed and wrote the staircase page, its Blender script and the morning page (`site/`), and made the demo video.
- **Kokoro** (Apache-2.0) speaks the video's narration. It is a synthetic voice.

## What is real and what is a stand-in

- The migrations are the real, pinned history of [Activepieces](https://github.com/activepieces/activepieces). Its `ee` folder is excluded. Nothing was sent upstream: repairs go to [a public fork](https://github.com/rdeepakpro/activepieces/pulls?q=is%3Apr).
- The database is PGlite (PostgreSQL compiled to WebAssembly) with generated rows, not anyone's production data. SAFE means safe for those rows.
- A few imports use reviewed shims, listed in the target profile. Migrations that cannot run this way are reported UNTESTED, never SAFE.
- On the fork, SonarQube analyzes the migration files, and its coverage is lines executed by the rehearsal rather than by hand-written tests.

## License

[MIT](LICENSE)
