// Only the profile bundler can resolve these target-style specifiers.
export const migrationSource = `
import type { MigrationInterface } from '../../migration';
import type { QueryRunner } from 'typeorm';
import { system } from '../../../helper/system/system';
import { AppSystemProp } from '../../../helper/system/system-props';
import { isNotOneOfTheseEditions } from '../../database-common';
import { DatabaseType } from '../../database-type';
import { ApEdition, ApEnvironment, TemplateStatus, flowStructureUtil } from '@activepieces/shared';
import { apId, isNil, chunk, RoleType, AIProviderName } from '@activepieces/core-utils';

import { table } from './background/1871000000000-ReshapeFlowRunListIndexesForBarrierChildren';
import { z } from 'zod';
import { DateOrString } from '@activepieces/pieces-framework';
import { gt } from 'semver';
import dayjs from 'dayjs';
import { randomBytes } from 'crypto';
import decompress from 'decompress';
import { sqliteConnection } from '../../sqlite-connection';
import { AddTriggerSqlite } from '../sqlite/1754477404726-AddTriggerSqlite';
import { encryptUtils } from '../../../helper/encryption';
import { migrationHelpers } from '../../migration-helpers';
const schema = z.object({ date: DateOrString.optional() }).chain();
export const refused = [() => gt(), () => dayjs(), () => randomBytes(), () => decompress(),
  () => sqliteConnection(), () => new AddTriggerSqlite(), () => schema.safeParse(1), () => DateOrString.parse('')];
export class ProfileProbe1900000000001 implements MigrationInterface {
  async up(runner: QueryRunner) {
    if (system.get(AppSystemProp.DB_TYPE) !== DatabaseType.PGLITE) throw new Error('Wrong database');
    if (isNotOneOfTheseEditions([ApEdition.COMMUNITY])) throw new Error('Wrong edition');
    if (system.get(AppSystemProp.ENVIRONMENT) !== ApEnvironment.TESTING) throw new Error('Wrong environment');
    system.globalLogger().info('probe');
    if (encryptUtils.decryptObject(encryptUtils.encryptObject(table)) !== 'background_migrations') throw new Error('bad shim');
    await runner.query('CREATE TABLE probe (id text PRIMARY KEY CHECK (length(id) = 21), edition text)');
    await migrationHelpers.withBackgroundMigrationLock({ fn: async () => {
      const options = { queryRunner: runner, table: 'probe', name: 'probe_index', columns: ['id'], unique: true, where: 'id IS NOT NULL' };
      await migrationHelpers.createIndexConcurrently(options);
      await migrationHelpers.createIndexConcurrently(options);
      await migrationHelpers.dropIndexConcurrently(options);
      await migrationHelpers.dropIndexConcurrently(options);
    }});
    for (const [value] of chunk([null, undefined], 1)) {
      if (isNil(value)) await runner.query('INSERT INTO probe VALUES ($1, $2)', [apId(), system.getEdition()]);
    }
  }

  async down(runner: QueryRunner) {
    if (system.get(AppSystemProp.ENVIRONMENT) !== ApEnvironment.TESTING) {
      flowStructureUtil.run(TemplateStatus.UNKNOWN, RoleType.UNKNOWN, AIProviderName.UNKNOWN);
    }
    await runner.query('DROP TABLE probe');
  }
}
`;
