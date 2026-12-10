import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb, type Db, schema } from "../index";
import { getAccountIdsForGroups, resolveGroupIds } from "../shared/group-filter";

export interface BankForecastManualEventInput {
  accountId: number;
  date: string;
  amount: number;
  direction: "income" | "expense";
  description: string;
}

export interface BankForecastManualEvent extends BankForecastManualEventInput {
  id: number;
}

const eventSelection = {
  id: schema.bankForecastManualEvents.id,
  accountId: schema.bankForecastManualEvents.accountId,
  date: schema.bankForecastManualEvents.date,
  amount: schema.bankForecastManualEvents.amount,
  direction: schema.bankForecastManualEvents.direction,
  description: schema.bankForecastManualEvents.description,
};

async function resolveBankForecastScope(
  groupIdParam: string | undefined,
  db: Db,
): Promise<{ groupIds: string[]; accountIds: number[] } | null> {
  const groupIds = await resolveGroupIds(db, groupIdParam);
  if (groupIds.length === 0) return null;

  const accountIds = await getAccountIdsForGroups(db, groupIds);
  if (accountIds.length === 0) return { groupIds, accountIds: [] };

  const rows = await db
    .select({ id: schema.accounts.id })
    .from(schema.accounts)
    .innerJoin(
      schema.institutionCategories,
      eq(schema.accounts.categoryId, schema.institutionCategories.id),
    )
    .where(
      and(inArray(schema.accounts.id, accountIds), eq(schema.institutionCategories.name, "銀行")),
    )
    .all();
  return { groupIds, accountIds: rows.map(({ id }) => id) };
}

async function resolveEventGroupId(db: Db, groupIds: string[], accountId: number) {
  const matches = await db
    .select({ groupId: schema.groupAccounts.groupId })
    .from(schema.groupAccounts)
    .where(
      and(
        inArray(schema.groupAccounts.groupId, groupIds),
        eq(schema.groupAccounts.accountId, accountId),
      ),
    )
    .all();
  return matches.length === 1 ? matches[0].groupId : null;
}

export async function getBankForecastManualEvents(
  groupIdParam?: string,
  db: Db = getDb(),
): Promise<BankForecastManualEvent[]> {
  const scope = await resolveBankForecastScope(groupIdParam, db);
  if (!scope || scope.accountIds.length === 0) return [];

  return db
    .select(eventSelection)
    .from(schema.bankForecastManualEvents)
    .where(
      and(
        inArray(schema.bankForecastManualEvents.groupId, scope.groupIds),
        inArray(schema.bankForecastManualEvents.accountId, scope.accountIds),
      ),
    )
    .orderBy(asc(schema.bankForecastManualEvents.date), asc(schema.bankForecastManualEvents.id))
    .all();
}

export async function createBankForecastManualEvent(
  input: BankForecastManualEventInput,
  groupIdParam?: string,
  db: Db = getDb(),
): Promise<BankForecastManualEvent | null> {
  const scope = await resolveBankForecastScope(groupIdParam, db);
  if (!scope?.accountIds.includes(input.accountId)) return null;
  const groupId = await resolveEventGroupId(db, scope.groupIds, input.accountId);
  if (groupId === null) return null;

  const now = new Date().toISOString();
  return db
    .insert(schema.bankForecastManualEvents)
    .values({ ...input, groupId, createdAt: now, updatedAt: now })
    .returning(eventSelection)
    .get();
}

export async function updateBankForecastManualEvent(
  id: number,
  input: BankForecastManualEventInput,
  groupIdParam?: string,
  db: Db = getDb(),
): Promise<BankForecastManualEvent | null> {
  const scope = await resolveBankForecastScope(groupIdParam, db);
  if (!scope?.accountIds.includes(input.accountId)) return null;
  const groupId = await resolveEventGroupId(db, scope.groupIds, input.accountId);
  if (groupId === null) return null;

  const updated = await db
    .update(schema.bankForecastManualEvents)
    .set({ ...input, updatedAt: new Date().toISOString() })
    .where(
      and(
        eq(schema.bankForecastManualEvents.id, id),
        eq(schema.bankForecastManualEvents.groupId, groupId),
        inArray(schema.bankForecastManualEvents.accountId, scope.accountIds),
      ),
    )
    .returning(eventSelection)
    .get();
  return updated ?? null;
}

export async function deleteBankForecastManualEvent(
  id: number,
  groupIdParam?: string,
  db: Db = getDb(),
): Promise<boolean> {
  const scope = await resolveBankForecastScope(groupIdParam, db);
  if (!scope || scope.accountIds.length === 0) return false;

  const deleted = await db
    .delete(schema.bankForecastManualEvents)
    .where(
      and(
        eq(schema.bankForecastManualEvents.id, id),
        inArray(schema.bankForecastManualEvents.groupId, scope.groupIds),
        inArray(schema.bankForecastManualEvents.accountId, scope.accountIds),
      ),
    )
    .returning({ id: schema.bankForecastManualEvents.id })
    .get();
  return deleted !== undefined;
}
