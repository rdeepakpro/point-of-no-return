# Night shift

Decide whether to retry the repeatedly crashing rollback or repair it manually. No repairs were accepted; 4 were returned. All existing agent records, agent run history, and chat rollout user records were lost, with no recovery source identified. No time was spent waiting on limits.

Rehearsed: 468; SAFE before: 345; merged: 0 (0 full, 0 partial); open: 2.

Elapsed: 0h 17m. Calls: 15 (0h 4m); reported input/output tokens: 653215/6169. Usage limits: 0 (0h 0m waiting); returns: 4.

## Repaired and merged

None.

## Open

- AddAgentTable1825000000000: Rollback crashed; stopped after repeated crashes, up dropped both original tables with CASCADE, destroying all existing agent records and agent_run history. The seeded rehearsal confirms one row lost from each table. No preserved recovery source is shown., SonarQube ERROR: , down drops the replacement agent table but recreates neither original table. Repair down by recreating public.agent first, then public.agent_run, matching the recorded pre-up column types, nullability, defaults, named primary keys, cascading foreign keys and indexes exactly. The released up migration discarded the original rows without preserving a recovery source, so schema restoration alone is p PR 2: https://github.com/rdeepakpro/activepieces/pull/2 · https://sonarqube.us/dashboard?id=rdeepakpro_activepieces&pullRequest=2
- DropChatRolloutUserTable1870000000000: Rollback crashed; stopped after repeated crashes, Up destroyed all rows in public.chat_rollout_user, including one observed seeded row. No recovery source was identified., SonarQube ERROR: , The released migration drops public.chat_rollout_user with CASCADE, and down is a no-op. Implement down(queryRunner) to recreate the original eight columns with their exact types, nullability and defaults, the named primary key, both ON DELETE CASCADE foreign keys, the unique userId index, and the partial non-null indexes on chattedAt and landedAt. This restores the schema but cannot recover delet PR 1: https://github.com/rdeepakpro/activepieces/pull/1 · https://sonarqube.us/dashboard?id=rdeepakpro_activepieces&pullRequest=1

## Needs a human

- AddAgentTable1825000000000: Rollback crashed; stopped after repeated crashes, up dropped both original tables with CASCADE, destroying all existing agent records and agent_run history. The seeded rehearsal confirms one row lost from each table. No preserved recovery source is shown., SonarQube ERROR: , down drops the replacement agent table but recreates neither original table. Repair down by recreating public.agent first, then public.agent_run, matching the recorded pre-up column types, nullability, defaults, named primary keys, cascading foreign keys and indexes exactly. The released up migration discarded the original rows without preserving a recovery source, so schema restoration alone is p PR 2: https://github.com/rdeepakpro/activepieces/pull/2 · https://sonarqube.us/dashboard?id=rdeepakpro_activepieces&pullRequest=2
- DropChatRolloutUserTable1870000000000: Rollback crashed; stopped after repeated crashes, Up destroyed all rows in public.chat_rollout_user, including one observed seeded row. No recovery source was identified., SonarQube ERROR: , The released migration drops public.chat_rollout_user with CASCADE, and down is a no-op. Implement down(queryRunner) to recreate the original eight columns with their exact types, nullability and defaults, the named primary key, both ON DELETE CASCADE foreign keys, the unique userId index, and the partial non-null indexes on chattedAt and landedAt. This restores the schema but cannot recover delet PR 1: https://github.com/rdeepakpro/activepieces/pull/1 · https://sonarqube.us/dashboard?id=rdeepakpro_activepieces&pullRequest=1

## Not reached

- billing1677286751592: Rollback changed the schema; not reached
- productEmbed1677894800372: Rollback crashed; not reached
- RemoveCollections1680986182074: Rollback crashed; not reached
- FixPieceMetadataOrderBug1694367186954: Rollback crashed; not reached
- AddPartialUniqueIndexForEmailAndPlatformIdIsNull1701096458822: Rollback crashed; not reached
- AddVerifiedAndChangeStatus1703769034497: Rollback lost data; not reached
- AddPlatformRoleToUser1713302610746: Rollback lost data; not reached
- RemoveShowActivityLog1716105958530: Rollback lost data; not reached
- AddAlertsEntityPostgres1716989780835: Rollback left a broken schema; not reached
- RemovePremiumPieces1727865841722: Rollback crashed; not reached
- MigrateSMTPInPlatform1729602169179: Rollback lost data; not reached
- AddConnectionOwner1730123432651: Rollback crashed; not reached
- SwitchToRouter1731019013340: Rollback crashed; not reached
- StoreTriggerEventsInFile1731247581852: Rollback lost data; not reached
- CreateProjectRoleTable1731424289830: Rollback lost data; not reached
- MigrateConnectionNames1731428722977: Rollback changed the schema; not reached
- AddGlobalConnectionsAndRbacForPlatform1731532843905: Rollback changed the schema; not reached
- AddProjectRelationInUserInvitation1732790412900: Rollback lost data; not reached
- RemoveWorkerType1734439097357: Rollback crashed; not reached
- AddUserIdentity1735590074879: Rollback crashed; not reached
- CreateTableWebhooks1741669458075: Rollback changed the schema; not reached
- ChangeManualTasksToTodo1742432827826: Rollback left a broken schema; not reached
- AddMcpPiece1744822233873: Rollback crashed; not reached
- ChangeExternalIdsForTables1747346473001: Rollback lost data; not reached
- RenameProjectBillingToPlatformPLan1747819919988: Rollback crashed; not reached
- AddMcpToolEntity1748352614033: Rollback left a broken schema; not reached
- RemoveDefaultLocaleFromPlatform1749733527371: Rollback lost data; not reached
- AddStepToIssuesTable1750017637712: Rollback lost data; not reached
- ChangeTodoActivityContentFormat1750354589729: Rollback lost data; not reached
- RevertTodoActivties1751217652277: Rollback lost data; not reached
- RemoveTerminationReason1751728035816: Rollback lost data; not reached
- AddFlowVersionToIssue1751927222122: Rollback lost data; not reached
- MakeTriggerNullable1753366163403: Rollback lost data; not reached
- AddTriggerSource1754478770608: Rollback lost data; not reached
- AddJobIdToTriggerRun1754510611628: Rollback lost data; not reached
- RemoveAgentTestPrompt1754863565929: Rollback crashed; not reached
- RemoveAgentRelationToTables1755954192258: Rollback lost data; not reached
- AddIndexOnTriggerRun1757557714045: Rollback lost data; not reached
- DeleteHandshakeFromTriggerSource1758108135968: Rollback lost data; not reached
- RemoveFlowRunDisplayName1759772332795: Rollback crashed; not reached
- RemoveAgentidFromMcpEntity1760452015041: Rollback lost data; not reached
- RemoveTriggerRunEntity1760993216501: Rollback lost data; not reached
- RemoveProjectNotifyStatus1761056570728: Rollback lost data; not reached
- DeprecateCopilot1761221158764: Rollback lost data; not reached
- RemoveTasksAndTasksLimit1761570485475: Rollback lost data; not reached
- DeleteLastChangelogDismissedAt1762018344394: Rollback left a broken schema; not reached
- RemoveProjectIdFromPieceMetadata1762358403172: Rollback lost data; not reached
- AddFailedStepAndDurationToRunPostgres1762886424449: Rollback lost data; not reached
- RemoveDurationAndAddArchivedAtIdxPostgres1763378445659: Rollback lost data; not reached
- AddProjectType1763644863137: Rollback crashed; not reached
- CreateTemplateTable1764777773932: Rollback left a broken schema; not reached
- DropProjectIdFromPieceMetadata1764866386989: Rollback lost data; not reached
- RemovePlatformSMTP1764945141702: Rollback lost data; not reached
- AddOpenRouterKeyToPlatformPlan1765109187883: Rollback lost data; not reached
- AddStepsExecutedAndAICreditsToFlowRun1765461560795: Rollback left a broken schema; not reached
- ChangeTeamsToPersonalInCommunity1765709274266: Rollback lost data; not reached
- AddMinutesSavedToFlowForAnalytics1765732721451: Rollback crashed; not reached
- MigrateOldTemplatesToNewSchema1765993826655: Rollback lost data; not reached
- DropLegacyTables1766015156683: Rollback left a broken schema; not reached
- RecreateMcpToolTable1766072572000: Rollback left a broken schema; not reached
- RemoveOpenRounterKeysFromPlatformPlan1766094015801: Rollback lost data; not reached
- AddPlatformAiCreditsPaymentTable1766186963979: Rollback lost data; not reached
- AddAuthConfigInAiProviders1766328841463: Rollback lost data; not reached
- AnalyticsAndOwnerToFlowId1767127482383: Rollback lost data; not reached
- AddFlowOwnerIndex1767610587266: Rollback lost data; not reached
- UpdateCacheStructure1767904545112: Rollback lost data; not reached
- AddOutdatedToReport1767994436597: Rollback lost data; not reached
- RemoveUsageCountFromTemplates1768738475196: Rollback lost data; not reached
- AddEventStreaming1769084311004: Rollback crashed; not reached
- RemoveOperatorRole1769613456917: Rollback lost data; not reached
- AddTableFolderForeignKey1769638834373: Rollback lost data; not reached
- DropWaitpointTimeoutSeconds1776342514732: Rollback lost data; not reached
- ReplacesSandboxWithVercelAiSdk1785000000000: Rollback left a broken schema; not reached
- MakeChatConversationPlatformWide1787000000000: Rollback lost data; not reached
- RemoveMcpServerStatus1790000000000: Rollback lost data; not reached
- DropDataManipulationEnabledFromPlatformPlan1803000000000: Rollback lost data; not reached
- DropBadges1804000000000: Rollback lost data; not reached
- DropPlatformPieceFilters1809000000000: Rollback lost data; not reached
- DropPieceTags1819000000000: Rollback lost data; not reached
- DropChatbot1828000000000: Rollback lost data; not reached
- DropTeamsBotInstallation1836000000000: Rollback lost data; not reached
- ClearAiUsageCopiedFromSharedCustomers1881000000000: Rollback lost data; not reached

## Cannot be undone

None.

## Mistakes or untested

- encryptCredentials1676505294811: Not tested, up failed: column "seed_3_id" does not exist
- removeCollectionVersion1678492809093: Not tested, up failed: column "displayname" of relation "collection" does not exist
- ChangeVariableSyntax1683898241599: Not tested, up failed: Cannot read properties of undefined (reading 'input')
- MakeStripeSubscriptionNullable1685053959806: Not tested, skip failed: Separately licensed (ee); not read or run
- AddTemplates1685538145476: Not tested, skip failed: Separately licensed (ee); not read or run
- ChangeToJsonToKeepKeysOrder1685991260335: Not tested, skip failed: Separately licensed (ee); not read or run
- AddPinnedAndBlogUrlToTemplates1686133672743: Not tested, skip failed: Separately licensed (ee); not read or run
- AddPinnedOrder1686154285890: Not tested, skip failed: Separately licensed (ee); not read or run
- AddProjectIdToTemplate1688083336934: Not tested, skip failed: Separately licensed (ee); not read or run
- AddBillingParameters1688739844617: Not tested, skip failed: Separately licensed (ee); not read or run
- AddAppSumo1688943462327: Not tested, skip failed: Separately licensed (ee); not read or run
- AddProjectMembers1689177797092: Not tested, skip failed: Separately licensed (ee); not read or run
- AddTasksPerDays1689336533370: Not tested, skip failed: Separately licensed (ee); not read or run
- RemoveCalculatedMetrics1689806173642: Not tested, skip failed: Separately licensed (ee); not read or run
- AddReferral1690459469381: Not tested, skip failed: Separately licensed (ee); not read or run
- AddAppConnectionTypeToTopLevel1691703023866: Not tested, up failed: column "type" of relation "app_connection" contains null values
- FlowTemplateAddUserIdAndImageUrl1694379223109: Not tested, skip failed: Separately licensed (ee); not read or run
- ProjectMemberRelations1694381968985: Not tested, skip failed: Separately licensed (ee); not read or run
- AddFeaturedDescriptionAndFlagToTemplates1694604120205: Not tested, skip failed: Separately licensed (ee); not read or run
- ModifyBilling1694902537045: Not tested, skip failed: Separately licensed (ee); not read or run
- AddDatasourcesLimit1695916063833: Not tested, skip failed: Separately licensed (ee); not read or run
- AddPlatform1697717995884: Not tested, skip failed: Separately licensed (ee); not read or run
- AddCustomDomain1698077078271: Not tested, skip failed: Separately licensed (ee); not read or run
- AddTriggerTestStrategy1707087022764: Not tested, up failed: Cannot create property 'testStrategy' on number '16'
- LogFileRelationWithFlowRun1725639666232: Not tested, up failed: insert or update on table "flow_run" violates foreign key constraint "fk_flow_run_logs_file_id"
- FieldAndRecordAndCellProjectId1734969829406: Not tested, up failed: column "projectId" of relation "field" contains null values
- AddMetadataFieldToFlowTemplates1744780800000: Not tested, skip failed: Separately licensed (ee); not read or run
- RenameTodoPostiveVariantName1745272231418: Not tested, up failed: statusOptions is not iterable
- AddConnectionIdsToFlowVersion1745530653784: Not tested, up failed: Unsupported: flowStructureUtil.extractFlowConnectionIds is not provided by the rehearsal profile
- AIProviderRedactorPostgres1748871900624: Not tested, up failed: Unsupported: decryptObject of external data is not provided by the rehearsal profile
- AddAgents1749405724276: Not tested, up failed: column "mcpId" of relation "agent" contains null values
- AddAgentOutput1749859119064: Not tested, up failed: column "outputType" of relation "agent" contains null values
- SplitUpPieceMetadataIntoTools1752004202722: Not tested, up failed: actionNames is not iterable
- AddTriggerNameToTriggerSource1757018269905: Not tested, up failed: column "triggerName" of relation "trigger_source" contains null values
- RestrictOnDeleteProjectForFlow1760376319952: Not tested, up failed: update or delete on table "project" violates foreign key constraint "FK_d82bfb4c7432a69dc2419083a0e" on table "app_credential"
- UnifyCommunityWithEnterprise1764867709704: Not tested, up failed: column "pieces" of relation "project_plan" contains null values
- AddPersonalProjectsForAllUsers1765107860778: Not tested, up failed: insert or update on table "project" violates foreign key constraint "fk_project_platform_id"
- RenameEnabledToolsToDisabledTools1791000000000: Not tested, up failed: cannot extract elements from an object
- AddAgentTable1825000000000: Rollback crashed; stopped after repeated crashes, up dropped both original tables with CASCADE, destroying all existing agent records and agent_run history. The seeded rehearsal confirms one row lost from each table. No preserved recovery source is shown., SonarQube ERROR: , down drops the replacement agent table but recreates neither original table. Repair down by recreating public.agent first, then public.agent_run, matching the recorded pre-up column types, nullability, defaults, named primary keys, cascading foreign keys and indexes exactly. The released up migration discarded the original rows without preserving a recovery source, so schema restoration alone is p PR 2: https://github.com/rdeepakpro/activepieces/pull/2 · https://sonarqube.us/dashboard?id=rdeepakpro_activepieces&pullRequest=2
- DropChatRolloutUserTable1870000000000: Rollback crashed; stopped after repeated crashes, Up destroyed all rows in public.chat_rollout_user, including one observed seeded row. No recovery source was identified., SonarQube ERROR: , The released migration drops public.chat_rollout_user with CASCADE, and down is a no-op. Implement down(queryRunner) to recreate the original eight columns with their exact types, nullability and defaults, the named primary key, both ON DELETE CASCADE foreign keys, the unique userId index, and the partial non-null indexes on chattedAt and landedAt. This restores the schema but cannot recover delet PR 1: https://github.com/rdeepakpro/activepieces/pull/1 · https://sonarqube.us/dashboard?id=rdeepakpro_activepieces&pullRequest=1
- BackfillEmailDomainFromPlatform1884000000000: Not tested, up failed: null value in column "verificationStatus" of relation "email_domain" violates not-null constraint
