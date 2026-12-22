interface Runner { query(sql: string): Promise<unknown> }

export const insertScheduleFromFlowsMigration: (queryRunner: Runner, log: unknown) => Promise<void> = async queryRunner => {
  const flows = await queryRunner.query(`SELECT "id" FROM "flow" WHERE "status" = 'ENABLED'`);
  if (Array.isArray(flows) && flows.length === 0) return;
  throw new Error('Unsupported: insertScheduleFromFlowsMigration cannot copy schedules from enabled flows');
};
