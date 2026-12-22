# Milestone 1 plan

Written by Tirion in Plan mode, then amended in review. **Where they differ, the amendments win.**

## Amendments

1. **No container.** The target machine has 8 GB of RAM and no container runtime. Run migration code in a separate Node child process started with `--permission` (file reads limited to the bundled migration and the worker; no writes, child processes, workers or addons), an empty allowlisted environment, a memory limit and a deadline. Block the network with `sandbox-exec` on macOS and `unshare --net` on Linux. If the network cannot be blocked, refuse to run unless `--allow-unsandboxed-network` is passed, and record that in the output. Document that this is weaker than a container.
2. **Non-transactional migrations are rehearsed, not skipped.** If a migration sets `transaction = false`, uses `CONCURRENTLY`, or controls transactions itself, rehearse it on a disposable copy of the database (PGlite `dumpDataDir` and `loadDataDir`) with no wrapping transaction. `UNTESTED` is for when that also fails. Record which method was used.
3. **The spike comes first, on our own fixtures.** Real Activepieces migrations are run only after the sandbox tests pass.

## Original plan

**Objective:** Build a deterministic CLI that executes real TypeORM migrations against PGlite and produces evidence-backed rollback verdicts. No agents, model calls, repairs, PR automation or reporting UI.

**Riskiest assumption:** Activepieces migrations can execute against PGlite without booting Activepieces. Unsupported extensions, application imports or TypeORM driver dependencies could prevent meaningful coverage.

**Quickest test:** Load the earliest migration and replay the shortest prerequisite chain reaching a suspected required-column rollback at commit `43b27a2`. Demonstrate that `down` succeeds empty and fails seeded. Do this before building the full engine.

## Ordered commits

### 1. Scaffold the TypeScript project

- Node `>=22.18.0`, npm lockfile, ESM, strict TypeScript with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
- Use TypeORM, PGlite, esbuild, Vitest and ESLint with type-aware `typescript-eslint`.
- Provide `build`, `typecheck`, `lint`, `test` and `coverage` scripts.

```text
src/
  cli.ts
  migrations/{discover,load}.ts
  sandbox/{runner,worker,protocol}.ts
  database/{pglite,query-runner,seed,snapshot}.ts
  rehearsal/{engine,compare,verdict}.ts
  output/jsonl.ts
  types.ts
tests/
  fixtures/
  unit/
  integration/
eslint.config.js
sonar-project.properties
tsconfig.json
```

### 2. Establish the execution sandbox

Run third-party migration code exclusively in a separate, disposable Node container:

- Disable networking; use an allowlisted, secret-free environment.
- Mount migration sources and approved dependencies read-only; exclude `.env`, credentials, `.git` and `ee`.
- Run unprivileged with read-only root, temporary scratch space, memory/CPU limits and a configurable 30-second execution deadline.
- Kill the entire container on timeout. Refuse unsandboxed fallback.
- Keep PGlite and verdict computation in the trusted parent. Exchange validated, bounded query requests and responses over stdio.

Sandbox failures produce `UNTESTED`.

### 3. Implement migration discovery and the compatibility spike

Discover `.ts` migrations, extract timestamps, order numerically and reject ambiguous identities.

Inside the sandbox, transpile with esbuild, erase type-only imports, resolve approved local dependencies and instantiate the exported migration class directly. Never bootstrap the application or initialize its production `DataSource`.

Provide a TypeORM-compatible `QueryRunner` adapter backed by parent-owned PGlite. Start with `query(sql, parameters)` and add helpers required by observed migrations. Unsupported APIs, imports and extensions produce explicit `UNTESTED` evidence.

Run the early compatibility test described above.

### 4. Build baseline replay and transaction isolation

Maintain two independent histories: seeded and empty.

- Replay preceding `up` migrations in timestamp order, including prerequisites before `--from`.
- For each selected migration, open a disposable transaction, prepare its data mode, snapshot, execute `up`, snapshot, execute `down`, snapshot and always roll back.
- Advance each baseline separately by applying only `up` outside the discarded rehearsal.
- Keep the empty variant free of synthetic rows; distinguish migration-created data.
- If baseline advancement fails, mark dependent rehearsals `UNTESTED` rather than continuing against incorrect schema.

Reject transaction-control statements and transaction-incompatible operations such as `CREATE INDEX CONCURRENTLY` as `UNTESTED`, including database-reported incompatibilities. Never silently skip SQL.

### 5. Implement deterministic seeding

Inspect PostgreSQL catalogs and seed every empty user table with at least one valid synthetic row.

Respect defaults, generated columns, enums, uniqueness, nullability and foreign-key dependency order. Use reproducible, distinguishable values that expose placeholder restoration.

Unresolvable cycles, unsupported types or unsatisfied constraints yield `UNTESTED` with table-level evidence.

### 6. Implement snapshots and comparison

Capture canonical schema definitions for columns, types, nullability, defaults, indexes, constraints and enums.

Capture complete row contents using lossless, type-aware serialization. Compare unordered row multisets, preserving duplicates and distinguishing NULL from empty values.

Produce structured schema and data differences for before/up/down snapshots.

### 7. Implement the five verdicts

Apply conservative classification:

| Verdict | Evidence |
|---|---|
| `UNTESTED` | Incomplete execution, unsupported operation or unreliable comparison |
| `POINT_OF_NO_RETURN` | Demonstrable irreversible destruction during `up`, with no surviving recovery source |
| `BROKEN` | Genuine `down` failure or schema mismatch |
| `LOSSY` | Schema restored but original data differs |
| `SAFE` | Exact schema and data restoration |

Do not infer irreversibility merely from a dropped column. Require demonstrable information loss; otherwise classify the observed rollback outcome.

Record both modes independently. Never issue aggregate `SAFE` unless both pass.

### 8. Deliver the CLI and JSONL contract

```bash
rehearse --migrations <dir> --out <file.jsonl> [--from <id>] [--to <id>]
```

Use inclusive migration identifiers. Validate ranges and paths. Emit one versioned JSON object per selected migration containing identity, both verdicts, aggregate verdict, differences, failure phase, SQLSTATE, timings and unsupported reasons.

Exit `0` for all-safe, `1` for non-safe results, `2` for fatal CLI errors.

### 9. Prove behavior with fixtures and quality checks

Create one fixture per verdict:

- **SAFE:** reversible index creation.
- **BROKEN:** restore a required column without a default on populated rows.
- **LOSSY:** restore incorrect values despite recovery data being available.
- **POINT_OF_NO_RETURN:** irreversibly truncate populated data.
- **UNTESTED:** concurrent index creation inside the rehearsal transaction.

Test both modes, prerequisite replay, isolation, timeouts, unsupported imports, snapshot normalization and JSONL output.

Require zero ESLint warnings and Vitest coverage of at least 90% lines and 85% branches. Export LCOV; configure SonarQube source/test separation, TypeScript configuration and coverage paths. Keep scanner credentials outside the worker.

### 10. Validate against Activepieces

Run the pinned migration corpus, excluding `ee`. Document compatibility gaps, reproducible commands and the brief’s README attribution.

**Acceptance checkpoint:** Confirm at least five real rollback failures through execution, not static suspicion. If fewer are confirmed, report the evidence and trigger the brief’s Poltergeist decision rather than expanding scope.

Carry out in: Build — the sandbox, database adapter, rehearsal pipeline and verdicts have sequential dependencies.
