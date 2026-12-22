# Point of No Return: build brief for Tirion

> You have a rollback plan. Has anyone ever run it?

An overnight crew that rehearses every database migration's rollback on seeded data, has Tirion repair the broken ones, and merges a repair only after the rehearsal and SonarQube both pass.

## Target

- First target: a fork of `activepieces/activepieces`, folder `packages/server/api/src/app/database/migration/postgres` (422 TypeORM migrations at commit `43b27a2`). MIT outside its `ee` folders; never touch `ee`.
- Static reading found 25 rollbacks that re-add a required column with no default. Postgres rejects that on a table with rows. These are suspects until a rehearsal confirms them.
- Stretch target: `Infisical/infisical` (Knex, 696 migrations, 31 with empty rollbacks).

## The rehearsal (plain code, no model)

For each migration, in order, in an embedded Postgres (PGlite), inside a transaction that is always discarded:

1. Seed every empty table with at least one row.
2. Snapshot schema (columns, types, nullability, defaults, indexes, constraints, enums) and row contents.
3. Run `up`, then `down`. Snapshot again and compare.
4. Repeat on an empty database, to show which failures only appear with data.

Verdicts:

| Verdict | Meaning |
|---|---|
| `SAFE` | Schema and data both return exactly |
| `BROKEN` | `down` fails, or a table, column or enum value is missing, extra or differently typed |
| `LOSSY` | Rows differ without structural breakage, even if schema details also drift |
| `DRIFT` | Rows and structure return but other schema details differ (defaults, nullability, constraints or indexes) |
| `POINT_OF_NO_RETURN` | `up` destroys data; no `down` can restore it. Needs a human |
| `UNTESTED` | The rehearsal could not run it. Always reported, never counted as safe |

## The crew (Omega)

| Agent | Job |
|---|---|
| Surveyor | Orders migrations, picks the next one, explains the risk in one sentence |
| Rehearser | Runs the rehearsal and records the verdict and evidence |
| Mender | Hands one `BROKEN` rollback and its evidence to Tirion, headless, in its own worktree |
| Inspector | Re-runs the rehearsal, checks the diff, pushes a PR, waits for SonarQube on that exact commit; sends findings back to Mender, at most twice |
| Night Clerk | Writes the log and the morning report from recorded facts only |

### Rules for repairs

- Only the body of `down` may change. A diff touching `up`, config, tests or other files is rejected.
- No new suppressions (`any`, `@ts-ignore`, `NOSONAR`, lint disables).
- A placeholder used to satisfy a required column is invented data. Such a repair is `LOSSY`, never `SAFE`.
- Merge only to our fork, and only with rehearsal and SonarQube gate green. No upstream pull requests without a human.

### Tirion call

`tirion --prompt @task.md --cd <worktree> --access workspace --prompt-permission-mode fail-on-ask --format result-json --timeout <s> --max-model-requests <n>`

Branch on `exit_classification`. Exit 75 means the provider connection failed: check what already ran before retrying. Do not pass GitHub or SonarQube tokens into its environment.

### When the model limit runs out

The model runs on a ChatGPT Plus plan, so expect limits. On a limit, log it with the reset time, keep rehearsing (that needs no model), queue the repairs, and retry after the reset. Never stop the night, and say so in the report.

## Surviving the plug

- One Omega workflow per migration, with every checkpoint written atomically to disk before the next step.
- Omega re-runs the step that was in flight. So each outside action has a key, `<migration>:<attempt>:<action>`, and looks for its own result first: does the branch, commit, PR or merge already exist?
- On start, clean up any orphaned Tirion process recorded by this run, and its worktree.
- Tests: `SIGKILL` during rehearsal, during Tirion, after push but before the PR is recorded, and during the SonarQube wait. Assert no repeated finished work and no duplicate PR.

## Log and morning report

- `runs/<night>/night-shift.log` (readable) and `events.jsonl` (source of truth). UTC timestamps, process IDs, every restart.
- One self-contained HTML page, in this order: "Can you roll back today?" and how many steps down are safe; what went wrong; what needs you; what was repaired, with PR and SonarQube links; the full list.
- Signature visual: a staircase descending into the dark, one step per migration, replayed from `events.jsonl`. Missing step = broken, new step = repaired, one-way door = point of no return. The page must work without the 3D.

## Schedule (PST)

| When | What |
|---|---|
| Tue morning | Repo, SonarQube project, rehearsal engine. **Checkpoint: at least 5 failures confirmed by rehearsal, or switch to Poltergeist** |
| Tue afternoon | Crew, Tirion hand-off, gate, kill tests |
| Tue evening | One-hour trial run, fix, freeze the code |
| Tue by midnight | Start the official run. Nobody touches it for 6+ hours |
| Overnight | Blender assets and report visuals, on a different machine or after the run |
| Wed 6:00-9:00 AM | Record the kill test and report, edit the video (3:00 maximum) |
| Wed 9:30 AM | Submit. The deadline is 10:29 AM |

## Verify early

- PGlite supports every extension the target's migrations need.
- The target's migrations load without booting the whole app.
- SonarQube Cloud analyzes PRs on the fork, and which conditions the event's gate applies.
- Omega and Tirion both run on this Mac within its memory.

## README must disclose

Claude Code was used for research, this brief and review. Tirion wrote the project.
