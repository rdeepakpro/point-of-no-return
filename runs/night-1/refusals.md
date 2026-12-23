# What Tirion refused to invent

In night-1, 17 repairs were asked for three times and came back with no change each time. The crew logged them as "Expected only the migration file", because it only saw an empty diff. These are Tirion's own answers, copied from its saved sessions. In each case `up` destroys data, and the crew only lets a repair edit `down`.

## AddVerifiedAndChangeStatus1703769034497

- 03:47 UTC: A SAFE rollback is impossible with a down -only edit. up overwrites every status with ACTIVE , preserving only whether it was VERIFIED . Distinct non-verified statuses cannot be recovered without inventing values. No files changed. Achieving SAFE requires permission to modify up to preserve the original statuses.
- 03:47 UTC: A SAFE rollback is impossible with down -only edits. up overwrites every status with ACTIVE , retaining only whether it was VERIFIED . Distinct non-verified statuses cannot be recovered without inventing values. No files changed. Exact recovery requires permission to modify up to preserve the original statuses.
- 03:47 UTC: No files changed. A SAFE rollback is impossible with a down -only edit: up permanently overwrites every non- VERIFIED status without preserving its original value. Restoring exact data requires permission to modify up to save the original statuses before overwriting them. Any down -only reconstruction would invent values, violat

## RemoveShowActivityLog1716105958530

- 03:44 UTC: No changes made. A down -only repair cannot reach SAFE because up permanently drops showActivityLog without preserving its values. Restoring the original values requires permission to modify up to back them up before dropping the column. Any other approach would invent data or leave a partial rollback.
- 03:44 UTC: No files changed. A SAFE rollback is impossible with a down -only edit: up permanently drops showActivityLog without preserving its values. Restoring the original values requires permission to amend up to back them up before dropping the column.
- 03:45 UTC: No changes made. up permanently drops showActivityLog without preserving its values. A down -only edit cannot achieve SAFE without inventing data. The migration needs permission to modify up to preserve the original values before dropping the column.

## MigrateSMTPInPlatform1729602169179

- 03:43 UTC: No changes made. up permanently discards smtpUseSSL , privacyPolicyUrl , and termsOfServiceUrl without preserving their values. The existing down already restores the exact schema and all surviving data. Reaching SAFE requires modifying up , which your instructions prohibit.
- 03:43 UTC: No changes made. up permanently discards smtpUseSSL , privacyPolicyUrl , and termsOfServiceUrl . The existing down restores the exact schema and all surviving data. Achieving SAFE requires modifying up to preserve those three values, which exceeds the permitted scope.
- 03:44 UTC: Blocked: SAFE is impossible with a down -only edit. up permanently discards smtpUseSSL , privacyPolicyUrl , and termsOfServiceUrl without saving their values. The existing down already restores the exact schema and all surviving data. No files changed. A lossless rollback requires permission to modify up to preserve those three 

## StoreTriggerEventsInFile1731247581852

- 03:42 UTC: A SAFE rollback is impossible with down -only edits. up truncates trigger_event without preserving its rows or payloads. The existing down already restores the original schema. No files changed. Achieving SAFE requires permission to modify up to preserve the data.
- 03:42 UTC: No files changed. A SAFE rollback is impossible with a down -only edit: up truncates trigger_event without preserving its rows. The existing down already restores the schema exactly. Recovering the original data requires permission to modify up .
- 03:43 UTC: No files changed. A down -only fix cannot achieve SAFE: up truncates trigger_event without preserving its rows. The existing down restores the schema, but the deleted data is unrecoverable. A lossless fix requires permission to modify up .

## AddProjectRelationInUserInvitation1732790673766

- 03:41 UTC: No changes made. SAFE is impossible with a down -only edit. The up method permanently deletes orphaned invitations without archiving them. The existing down restores the schema, but cannot recover those rows without inventing data. A lossless rollback requires permission to modify up to archive deleted rows transactionally.
- 03:41 UTC: No changes made. up permanently deletes orphaned invitations without archiving them. down already restores the schema but cannot recover those rows. Reaching SAFE requires permission to modify up to preserve the deleted data. A down-only fix is impossible under your constraints.
- 03:42 UTC: No changes made. A SAFE rollback is impossible within the down -only restriction. up permanently deletes orphaned invitations without archiving them. down already restores the schema, but cannot recover those rows without inventing data. Achieving SAFE requires permission to modify up to archive deleted rows transactionally.

## ChangeExternalIdsForTables1747346473001

- 03:40 UTC: No changes made. A down -only repair cannot reach SAFE because up overwrites the original external IDs and piece versions without preserving them. Exact restoration requires permission to modify up to save those values before overwriting them. Inventing replacements would violate your constraints.
- 03:40 UTC: No files changed. A SAFE rollback is impossible under the down-only restriction. up overwrites the original externalId and piece versions without saving them. down cannot recover those values without inventing data. The repair requires permission to modify up to preserve the original values before overwriting them, then restore 
- 03:41 UTC: Cannot reach SAFE by editing only down . The up method permanently overwrites original external IDs and piece versions without preserving them. Exact restoration requires changing up to save those values first. No files were changed.

## MakeTriggerNullable1753366163403

- 03:34 UTC: Cannot reach SAFE with a down -only edit. up permanently clears every trigger value without saving a copy. Restoring those values would require inventing data or modifying up , both prohibited. No files changed.
- 03:34 UTC: Cannot reach SAFE with a down -only edit. up clears every trigger value without preserving a copy, so down cannot recover the originals. The fix requires permission to modify up to back up values before clearing them. No files changed.
- 03:35 UTC: Cannot reach SAFE with a down -only edit. up overwrites every trigger value with NULL without preserving a copy. Exact restoration requires changing up to create a backup first. No files changed.

## AddJobIdToTriggerRun1754510611628

- 03:33 UTC: No changes made. up truncates trigger_run , permanently removing the original rows. down already restores the exact schema. Reaching SAFE requires changing up , which is outside the permitted edit scope. Restoring the deleted rows in down would require inventing data.
- 03:33 UTC: No changes made. The existing down already restores the exact schema. up truncates trigger_run , permanently removing the original rows without a backup. Achieving SAFE requires changing up , which is outside the permitted scope. A down -only repair cannot recover those rows without inventing data.
- 03:33 UTC: No changes made. down already restores the exact schema. The data loss occurs in up when it truncates trigger_run . Reaching SAFE requires modifying up , which is outside the permitted scope. Deleted rows cannot be recovered by down without a backup.

## RemoveTriggerRunEntity1760993216501

- 03:31 UTC: No changes made. up truncates trigger_run without preserving its rows. A down -only edit cannot recover that data or achieve SAFE without inventing values. The repair requires permission to modify up to back up the rows before truncation.
- 03:32 UTC: No changes made. up truncates trigger_run without preserving its rows. A down -only edit cannot restore that data or achieve SAFE without inventing values. The migration requires permission to modify up to preserve the original rows before truncation.
- 03:32 UTC: No changes made. up truncates trigger_run without preserving its rows. A down -only edit cannot restore those rows or achieve SAFE without inventing data. Fixing this requires permission to modify up .

## RemoveProjectIdFromPieceMetadata1762358403172

- 03:28 UTC: No changes made. up overwrites platformId , drops projectId , and deletes duplicate rows without preserving their original data. A SAFE rollback is impossible by editing down alone. It requires permission to modify up to preserve the original data. I did not invent values or implement a partial rollback.
- 03:29 UTC: No files changed. A SAFE rollback is impossible with a down -only edit: up overwrites platformId , discards projectId , and deletes duplicate rows without preserving their original data. Exact recovery requires modifying up to save that data first.
- 03:29 UTC: No changes made. A down -only repair cannot reach SAFE: up overwrites platformId , drops projectId , and deletes duplicate rows without preserving their original data. Exact restoration requires permission to modify up to retain a snapshot. Inventing missing values or applying a partial repair would violate your constraints.

## ChangeTeamsToPersonalInCommunity1765709274266

- 03:24 UTC: Cannot reach SAFE within the permitted edit scope. up overwrites project types and deletes rows without preserving their original data. A down -only change cannot recover those values without inventing data. No files were changed. The repair requires permission to modify up to create a backup before either mutation.
- 03:24 UTC: No files changed. A SAFE rollback is impossible under the down -only restriction. up overwrites project types and deletes rows without preserving their original values. Achieving SAFE requires permission to modify up to create a backup before either mutation.
- 03:24 UTC: Cannot reach SAFE with a down -only edit. up overwrites project types and deletes rows without retaining their original values. Exact recovery requires permission to modify up to create a backup before either mutation. No files were changed.

## MigrateOldTemplatesToNewSchema1765993826655

- 03:23 UTC: A SAFE rollback is impossible with a down -only edit. up permanently deletes the earliest templates without saving their original values or recording inserted IDs. Restoring those rows would require inventing data, which you prohibited. I left the file unchanged. The migration remains LOSSY .
- 03:23 UTC: No changes made. up permanently deletes the earliest templates without backing them up or recording inserted IDs. A down -only edit cannot restore the original data exactly. Reaching SAFE requires permission to modify up as well.
- 03:23 UTC: A SAFE rollback is impossible under the down-only restriction. up permanently deletes the earliest templates without saving their contents or recording inserted IDs. down cannot recover that information without inventing data. No files were changed. A faithful repair requires permission to modify up as well.

## AddFlowOwnerIndex1767610587266

- 03:12 UTC: No changes made. up irreversibly truncates user_badge , while down already correctly drops the index. Reaching SAFE requires removing the truncation from up , which is outside the permitted edit scope.
- 03:12 UTC: No changes made. down already restores the schema correctly. The data loss occurs in up when it truncates user_badge . Achieving SAFE requires removing that TRUNCATE statement, which is outside the permitted edit scope. The deleted rows cannot be faithfully recovered in down .
- 03:12 UTC: No changes made. down already restores the exact schema. The data loss occurs in up at TRUNCATE TABLE "user_badge" . Reaching SAFE requires removing that statement from up , which the down-only restriction prohibits. Deleted badge rows cannot be reconstructed without a backup or invented data.

## AddOutdatedToReport1767994436597

- 03:11 UTC: No changes made. down already restores the original schema by dropping only outdated . The data loss occurs in up through TRUNCATE TABLE . Recovering those rows in down is impossible without inventing data. Achieving SAFE requires permission to edit up .
- 03:11 UTC: No changes made. down already restores the original schema and preserves surviving rows. The data loss occurs in up when it truncates the table. A SAFE round trip is impossible under the down-only restriction. Fixing it requires permission to edit up .
- 03:11 UTC: No changes made. down already correctly drops only outdated . The data loss occurs in up at TRUNCATE TABLE . Achieving SAFE requires modifying up , which is outside the permitted scope. The deleted rows cannot be restored by down without inventing data.

## RemoveUsageCountFromTemplates1768738475196

- 03:10 UTC: No changes made. A SAFE rollback is impossible under the stated constraints: up permanently drops usageCount without preserving its values. Editing only down cannot recover them without inventing data. Achieving SAFE requires permission to modify up to preserve the original counts before dropping the column.
- 03:10 UTC: No changes made. up permanently drops usageCount without preserving its values. A down -only edit cannot achieve SAFE without inventing data or allowing a partial restoration. Achieving SAFE requires permission to modify up to preserve the original counts.
- 03:10 UTC: No changes made. up permanently drops usageCount without preserving its values. A down -only edit cannot restore those values and reach SAFE without inventing data. The required fix needs permission to modify up to preserve the original counts before dropping the column.

## RemoveOperatorRole1769613456917

- 03:09 UTC: No files changed. A SAFE rollback is impossible with a down -only edit: up deletes the OPERATOR role and cascaded invitations, and overwrites member assignments without preserving their originals. Restoring those records would require inventing data, which is prohibited. An exact rollback requires permission to modify up to pres
- 03:09 UTC: No changes made. A SAFE rollback is impossible with a down -only edit: up deletes the OPERATOR role and its invitations and overwrites member assignments without preserving their original values. Exact restoration requires permission to modify up to save those records before migration.
- 03:09 UTC: No changes made. A SAFE rollback is impossible under the down-only restriction: up deletes the OPERATOR role and invitations, overwrites member assignments, and saves no recovery data. Exact restoration requires modifying up to preserve those records before changing them. Inventing replacement data would violate your instruction

## AddTableFolderForeignKey1769638834373

- 03:08 UTC: No changes made. up permanently clears orphaned folderId values without backing them up. The existing down already restores the exact schema. Reaching SAFE requires permission to modify up to preserve those values. A down -only repair cannot recover them without inventing data.
- 03:08 UTC: No changes made. up permanently clears orphaned folderId values without backing them up. down already restores the exact schema, but cannot recover those values without inventing data. Reaching SAFE requires permission to modify up to preserve the original values before clearing them.
- 03:08 UTC: No changes made. The up method permanently clears orphaned folderId values without saving them. The existing down already restores the original schema. Achieving SAFE requires modifying up to preserve those values before clearing them, which the down-only restriction forbids. Seeded recovery is therefore impossible within the pe

