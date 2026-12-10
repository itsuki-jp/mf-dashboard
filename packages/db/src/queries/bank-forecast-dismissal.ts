import { inArray, sql } from "drizzle-orm";
import { getDb, type Db, schema } from "../index";
import { getAccountIdsForGroups, resolveGroupIds } from "../shared/group-filter";

export interface BankForecastDismissalInput {
  accountId: number;
  direction: "income" | "expense";
  recurringIdentity: string;
  dismissedThroughDate: string;
}

export async function getBankForecastDismissals(groupIdParam?: string, db: Db = getDb()) {
  const groupIds = await resolveGroupIds(db, groupIdParam);
  const accountIds = await getAccountIdsForGroups(db, groupIds);
  if (accountIds.length === 0) return [];

  return db
    .select({
      accountId: schema.bankForecastDismissals.accountId,
      direction: schema.bankForecastDismissals.direction,
      recurringIdentity: schema.bankForecastDismissals.recurringIdentity,
      dismissedThroughDate: schema.bankForecastDismissals.dismissedThroughDate,
    })
    .from(schema.bankForecastDismissals)
    .where(inArray(schema.bankForecastDismissals.accountId, accountIds))
    .all();
}

export async function dismissBankForecastCandidate(
  input: BankForecastDismissalInput,
  groupIdParam?: string,
  db: Db = getDb(),
): Promise<boolean> {
  const groupIds = await resolveGroupIds(db, groupIdParam);
  const accountIds = await getAccountIdsForGroups(db, groupIds);
  if (!accountIds.includes(input.accountId)) return false;

  const now = new Date().toISOString();
  await db
    .insert(schema.bankForecastDismissals)
    .values({ ...input, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: [
        schema.bankForecastDismissals.accountId,
        schema.bankForecastDismissals.direction,
        schema.bankForecastDismissals.recurringIdentity,
      ],
      set: {
        dismissedThroughDate: sql`max(${schema.bankForecastDismissals.dismissedThroughDate}, excluded.dismissed_through_date)`,
        updatedAt: now,
      },
    });
  return true;
}
