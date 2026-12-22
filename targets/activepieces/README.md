# Activepieces Postgres rehearsal profile

Use a reviewed registration manifest, not a directory scan. The supplied history measurements describe 468 registrations across folders, nine shared timestamps and two filename/class timestamp mismatches. Preserve registration order, use class names and timestamps, and represent out-of-scope registrations with `excluded` reasons, never paths into `ee`. The profile has no skips. This repository tests its own fixtures only; it does not ship or validate a third-party corpus.

After the sandbox tests pass on the host, with your own manifest and checkout:

```sh
npm run rehearse -- --manifest registrations.json --root /path/to/checkout \
  --profile targets/activepieces/profile.json --out activepieces.jsonl
```

For two processes, give the first `--to` and the second `--from` using adjacent class names in stable timestamp order. Use separate output files. Both replay their prerequisites. See the [CLI and verdicts](../../README.md#rehearse).

- `setup.sql` creates `background_migrations` before each history. Unlike the engine's TypeORM `migrations` table, it participates in snapshots and seeding.
- `sources` admits exactly the two background modules for reshaping flow-run indexes and backfilling piece translations, under `packages/server/api/src/app/database/migration/postgres/background/`. Their runtime imports go through the same profile. No application bootstrap or package resolution.
- `system` selects community (`ce`), PGlite and **test** (`test`) to avoid the branch that reads local SQLite. Logs are silent. `migrationHelpers` invokes the lock callback without locking and uses ordinary conditional index DDL, not concurrent operations.
- `apId()` is a deterministic 21-character counter, unique only within one worker. `RoleType`, `TemplateStatus` and `AIProviderName` expose only the supported constants. The reversible `encryptUtils` envelope contains plaintext, not encryption. Never supply real secrets.
- Zod and `DateOrString` support schema declaration only. Parsing, semver comparisons, dayjs, crypto, decompression, SQLite, flow transformations and PostgreSQL sanitization are unsupported. Refusals yield UNTESTED rather than invented results. Unmapped runtime imports fail at bundle time.
