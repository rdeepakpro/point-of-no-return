# The night crew

One command, `npm run night`, works through a target's failing rollbacks until morning. It can be killed at any moment and started again with the same command.

## Principles

1. **Code decides facts, models make judgements.** Rehearsals, diffs, scheduling, merging and counting are plain code. A model diagnoses, repairs, reviews and writes prose. No model output can change a verdict, open a gate or alter a number.
2. **Nothing merges on a promise.** A merge needs a passing rehearsal of the exact commit (a full or proven partial repair, defined below), a diff confined to `down` as specified below with no new findings from Sonar's published JavaScript and TypeScript rules, the Inspector's approval, and SonarQube's OK on that same commit.
3. **Data that `up` destroyed cannot be repaired.** The crew says so and moves on.
4. **Every outside action is safe to repeat.** Omega re-runs the step that was in flight when the process died.

## Crew

| Member | Kind | Job |
|---|---|---|
| Rehearser | code (our engine) | Runs up, down, compare; produces evidence |
| Surveyor | Omega agent | Reads one migration's evidence and source; returns a diagnosis: repairable, partly repairable or not, why, and a repair brief |
| Mender | Omega-supervised Tirion run | Edits the `down` body in its own worktree; never uses `arguments`. Only when `down` has no parameters and `QueryRunner` is already imported may it also insert `queryRunner: QueryRunner` as the sole parameter. Everything else must remain byte-for-byte identical. |
| Inspector | Omega agent, after code checks | Reviews the diff and new evidence for dishonest fixes (invented values, swallowed errors, conditions that skip work); approves or returns it with a reason, at most 2 returns |
| Night Clerk | Omega agent | Writes the morning report's prose from recorded facts |

Agents use a custom Omega provider that answers through the Tirion CLI. The Mender is Tirion itself, run through Omega's subagent runner.

## One migration's workflow

An Omega workflow (`defineWorkflow`, `AgentWorkflowRunner`), with its checkpoint written atomically to disk after every superstep:

`rehearse_before` -> `diagnose` -> `mend` -> `check_diff` -> `rehearse_after` -> `inspect` -> `publish` -> done

- Not repairable: skip to `record_only`.
- `check_diff`, `rehearse_after` or `inspect` may send it back to `mend` with the reason, at most twice, then it is recorded as failed.
- `check_diff` runs recommended SonarJS rules without type services on both sources in memory. Only additional occurrences are returned; the log records the count. This does not replace the hosted gate.
- `rehearse_after` rehearses a private preview to determine the commit message, then checks the exact labelled commit before review. A changed proof goes back to the Mender.
- `publish` pushes the branch and opens the pull request, then the workflow ends. Landing is separate, so a slow SonarQube never blocks the next repair.

**Landing** (code only, polled between workflows): find the pull request, require SonarQube OK where the analyzed commit equals the head commit, merge with a head-commit match, re-rehearse the merged file, record. After a push, publication polls GitHub every 3 seconds for up to 90 seconds; lag is retryable, not a crash. Landing checks the remote branch before treating a different reported head as a change. ERROR returns the failed conditions and issues to the Mender if returns remain. Coverage alone with no issues stops as `gate_failed` under Needs a human. No answer within a configured time leaves the pull request open and says so.

The fork workflow rehearses changed migrations in a read-only job before the separate authenticated scan. Coverage means **lines executed by the rehearsal**, not hand-written tests. Only trial executions count; the parent checks worker counters against the original TypeScript maps. The default gate is unchanged.

## Order of work

BROKEN in released migrations, then BROKEN elsewhere, then LOSSY and DRIFT, newest first within each. LOSSY items get a diagnosis; only those with a repairable part go to the Mender. When the queue is empty, patrol: at an interval, fetch the upstream default branch, rehearse migrations that are new or changed, and queue failures. An idle patrol logs that it found nothing.

## Full and partial repairs

A repair is **full** when the rehearsal afterwards is SAFE. Many broken rollbacks cannot reach that: `up` deleted rows, so even a perfect `down` returns an empty table. Such a repair is **partial**, and can still land, but only when the engine proves all of this from the snapshots, without a model:

- `down` runs without error in both modes, and the empty-database mode restores the schema exactly, or differs only as the last point allows.
- Every difference in data lies in a table or column that `up` itself removed. Everything that survived `up` is identical to the original.
- A same-name replacement with a different PostgreSQL table OID counts as a removal. OIDs are internal proof metadata, never part of compared schemas or results.
- Nothing was invented: rows of a removed table stay absent, and values of a removed column are null or that column's original default.
- A restored column may be nullable where the original was not, because its values are gone. No other schema difference is allowed.

The engine compares surviving cells by primary key, or as a sorted multiset with duplicates when no key exists. It checks all rows, not the first mismatch recorded in a difference, and never executes a default expression to guess a value. Each mode records `recovery` separately. The crew requires proof in both modes, before publication and after merge. Only BROKEN → LOSSY can land as partial. LOSSY or DRIFT must become SAFE; for LOSSY already proved partial, record the Surveyor's diagnosis without calling the Mender.

Otherwise it is not a repair. A partial repair is always labelled as such in the commit, pull request, log and report, together with what stays lost. The migration's verdict remains LOSSY; it is never counted as SAFE.

## Repeat safety

Every outside action has a key `<migration>:<attempt>:<action>` in an append-only effects journal: `intent` before, `done` with its result after, both synced to disk. On restart, an `intent` without `done` is reconciled by asking the outside world first:

| Action | How it is checked before repeating |
|---|---|
| mend | A commit with trailer `Night-Key: <key>` on the branch; otherwise reset the crew's own worktree and run again |
| push | Remote branch already at the commit |
| open pull request | An existing pull request for that head branch |
| merge | Pull request already merged |
| model call | Reuse the recorded answer for the same key; otherwise ask again |

The result: finished work is never redone, and at most the one step in flight is repeated.

## The log

`runs/<night>/events.jsonl`: one JSON object per line with `seq`, `at` (UTC), `type`, `member`, `migration`, `key`, `data`, `prev` and `hash` (SHA-256 over the previous hash and this line), synced as written. It records every start, stop, resume (with what was skipped and what was repeated), step, verdict, model call (duration, tokens), permission refusal, usage limit, pull request, SonarQube result and merge. A heartbeat every minute; a gap over 3 minutes is itself logged as a gap, never hidden. `npm run night:verify` checks the chain, and reports the longest run without a gap or restart. A torn last line after a kill is moved to `torn.log` and recorded, not silently dropped. The chain shows accidental or later edits; it is not proof against someone rewriting the whole file, and the README says so.

No home paths, account names, emails, tokens or environment values in the log. Database evidence is synthetic.

## Limits and refusals

- Usage limit: log it with the reset time if known, keep rehearsing and landing, resume all model work 30 seconds after a future reset within eight days, otherwise use backoff. Limited calls consume neither model nor mend caps.
- A Tirion permission refusal or timeout fails that attempt; the crew continues.
- One failed migration never stops the night. The same unexpected crash twice on one item quarantines it.
- Per-night caps on model calls, Tirion runs, pull requests and wall time, all in the config.

## Guard rails

- Writes only to the configured fork; refuses to start if that is the upstream repository. Never force-pushes, never edits `ee`, never touches SonarQube settings.
- Use the configured GitHub noreply identity for author and committer, check both emails throughout the push range and request that author email for merges.
- Exactly one crew process per run directory (a lock with stale-owner detection).
- Tirion runs with workspace access, required shell sandbox and fail-on-ask, in the crew's own worktree.

## Morning report

`runs/<night>/report.md` and `report.json`: SAFE count; repaired and merged; ready but not published in dry runs; open; needs a human, with why; not reached; cannot be undone, with what is lost; what the crew got wrong or could not test; totals, durations and token use. Every number comes from `report.json`, computed from the log. The Clerk's prose may contain no digits that are not in the facts it was given; otherwise it is discarded and a plain template is used, which the report states.
