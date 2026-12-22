# Activepieces Postgres rehearsal profile

`--profile targets/activepieces/profile.json` targets the Postgres migration imports described for `43b27a2`. It has no skips. Only our own fixture has been rehearsed, not the target corpus.

The six exact runtime specifiers share one stand-in module. `../../migration` and `typeorm` are expected to disappear as type-only imports. The profile does not start the application or load its packages.

- `system` selects community edition (`ce`) and production (`prod`). Edition checks exclude enterprise (`ee`) and cloud (`cloud`) unless the list also includes community. Testing is `test`. The four logger methods are silent to protect the worker's stdout protocol.
- `DB_TYPE` selects `DatabaseType.PGLITE` so migrations can avoid `CONCURRENTLY`. The setting names and `PGLITE` are local comparison tokens, not a claim about persisted values or the behavior of a standalone Postgres server.
- `apId()` is a deterministic 21-character counter, unique only within one module instance. Fresh workers restart the sequence, so IDs can collide across migrations. `isNil` checks only null and undefined. `chunk` takes a positive integer size.
- Unknown settings and properties throw. `TemplateStatus`, `RoleType`, `AIProviderName`, `flowStructureUtil` and encryption are importable placeholders only: accessing their members fails rather than inventing application values or transformations. Other unmapped runtime imports fail at bundle time.
