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

export class ProfileProbe1900000000001 implements MigrationInterface {
  async up(runner: QueryRunner) {
    if (system.get(AppSystemProp.DB_TYPE) !== DatabaseType.PGLITE) throw new Error('Wrong database');
    if (isNotOneOfTheseEditions([ApEdition.COMMUNITY])) throw new Error('Wrong edition');
    if (system.get(AppSystemProp.ENVIRONMENT) !== ApEnvironment.PRODUCTION) throw new Error('Wrong environment');
    system.globalLogger().info('probe');
    await runner.query('CREATE TABLE probe (id text PRIMARY KEY CHECK (length(id) = 21), edition text)');
    for (const [value] of chunk([null, undefined], 1)) {
      if (isNil(value)) await runner.query('INSERT INTO probe VALUES ($1, $2)', [apId(), system.getEdition()]);
    }
  }

  async down(runner: QueryRunner) {
    if (system.get(AppSystemProp.ENVIRONMENT) === ApEnvironment.TESTING) {
      flowStructureUtil.run(TemplateStatus.UNKNOWN, RoleType.UNKNOWN, AIProviderName.UNKNOWN);
    }
    await runner.query('DROP TABLE probe');
  }
}
`;
