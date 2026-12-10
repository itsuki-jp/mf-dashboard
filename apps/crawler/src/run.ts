import { closeDb, initDb, type Db } from "@mf-dashboard/db";
import { getAccountMfIds } from "@mf-dashboard/db/repository/accounts";
import {
  synchronizeMoneyForwardProfiles,
  updateMoneyForwardProfileScrapeStatus,
  type MoneyForwardProfileScrapeStatus,
} from "@mf-dashboard/db/repository/profiles";
import { buildCleanupGroupIds } from "./cleanup-groups.js";
import {
  handleCrawlerFailure,
  runAnalyticsPhase,
  runAuthPhase,
  runCashFlowHistoryPhase,
  runInstitutionCategoryPhase,
  runLoadPhase,
  runNotificationPhase,
  runSavePhase,
  runScrapePhase,
  runSetupPhase,
  type CrawlerRuntime,
} from "./crawler-phases.js";
import {
  CRAWLER_STEPS,
  normalizeCrawlerError,
  runCrawlerStep,
  type CrawlerProgressReporter,
} from "./crawler-progress.js";
import { resolveHistoryFetchPolicy } from "./history-policy.js";
import { error, info, warn } from "./logger.js";
import {
  createProfileCompletedStatus,
  createProfileFailedStatus,
  createProfileRunningStatus,
  sliceProfileRunState,
} from "./profile-run-status.js";
import { createGroupScope } from "./scrapers/group.js";
import { notifyWebRefresh } from "./web-refresh.js";

async function disposeGroupScope(
  groupScope: Awaited<ReturnType<typeof createGroupScope>>,
  crawlFailed: boolean,
): Promise<void> {
  try {
    await groupScope[Symbol.asyncDispose]();
  } catch (restoreError) {
    if (!crawlFailed) throw restoreError;
    warn("Group restoration also failed after the crawl had already failed");
  }
}

export interface RunCrawlerOptions {
  profileId?: string;
  history?: boolean;
}

export async function runCrawler(
  progress: CrawlerProgressReporter,
  options: RunCrawlerOptions = {},
): Promise<void> {
  const { crawler: config, profiles } = await runLoadPhase();
  const failures: unknown[] = [];
  const enabledProfiles = profiles.filter(({ enabled }) => enabled);
  const selectedProfiles = options.profileId
    ? enabledProfiles.filter(({ id }) => id === options.profileId)
    : enabledProfiles;

  if (options.profileId && selectedProfiles.length === 0) {
    throw new Error("Requested Money Forward profile is not enabled");
  }

  try {
    const db = await initDb();
    await db.transaction((transaction) => synchronizeMoneyForwardProfiles(transaction, profiles));
  } finally {
    closeDb();
  }

  for (const profile of selectedProfiles) {
    const profileProgress = createProfileProgressReporter(progress, profile.id);
    try {
      await runProfileCrawler(config, profile, profileProgress, options);
    } catch (err) {
      failures.push(err);
      warn(`Money Forward profile ${profile.id} failed; continuing with the next profile.`);
    }
  }

  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) {
    throw new AggregateError(failures, `${failures.length} Money Forward profiles failed`);
  }

  info("Completed all enabled Money Forward profiles!");
}

function createProfileProgressReporter(
  progress: CrawlerProgressReporter,
  profileId: string,
): CrawlerProgressReporter {
  const timelineStartIndex = progress.getState().timeline.length;
  return {
    ...progress,
    getState: () => sliceProfileRunState(progress.getState(), timelineStartIndex),
    startStep: (step, metadata) =>
      progress.startStep({ ...step, label: `[${profileId}] ${step.label}` }, metadata),
  };
}

async function runProfileCrawler(
  config: Awaited<ReturnType<typeof runLoadPhase>>["crawler"],
  profile: Awaited<ReturnType<typeof runLoadPhase>>["profiles"][number],
  progress: CrawlerProgressReporter,
  options: RunCrawlerOptions,
): Promise<void> {
  let runtime: CrawlerRuntime | null = null;

  info(`Starting Money Forward profile: ${profile.id}`);
  try {
    const activeRuntime = await runSetupPhase(config, profile);
    runtime = activeRuntime;
    await recordProfileStatus(profile.id, createProfileRunningStatus(), activeRuntime.db);
    await runCrawlerStep(
      progress,
      CRAWLER_STEPS.authentication,
      () => runAuthPhase(activeRuntime.page, activeRuntime.context, profile),
      { failureCode: "auth_failed" },
    );

    let scrapeResult: Awaited<ReturnType<typeof runScrapePhase>>;
    let originalGroup: Awaited<ReturnType<typeof createGroupScope>>["originalGroup"];
    const groupScope = await createGroupScope(activeRuntime.page);
    let crawlFailed = false;
    try {
      originalGroup = groupScope.originalGroup;
      const existingAccountMfIds = await getAccountMfIds(activeRuntime.db, profile.id);
      scrapeResult = await runScrapePhase(activeRuntime.page, config, progress);
      const historyPolicy = resolveHistoryFetchPolicy({
        forceHistory: config.isHistoryMode || options.history === true,
        existingAccountMfIds,
        registeredAccountMfIds: scrapeResult.globalData.registeredAccounts.accounts.map(
          ({ mfId }) => mfId,
        ),
      });
      if (historyPolicy.newAccountCount > 0) {
        info(
          `Detected ${historyPolicy.newAccountCount} new account(s); fetching all available history.`,
        );
      }
      const effectiveConfig = {
        ...config,
        isHistoryMode: historyPolicy.shouldFetchHistory,
        forceHistory: config.refreshHistory === true || options.history === true,
      };
      const cleanupResult = config.cleanupGroups
        ? buildCleanupGroupIds(scrapeResult.groupDataList)
        : null;
      if (config.cleanupGroups && !cleanupResult) {
        warn(
          "Skipped group cleanup because no groups were scraped; group selector retrieval may have failed.",
        );
      }
      const institutionCategories = await runCrawlerStep(
        progress,
        CRAWLER_STEPS.institutionCategories,
        () => runInstitutionCategoryPhase(activeRuntime.page),
      );
      await runCrawlerStep(progress, CRAWLER_STEPS.databaseSave, () =>
        runCashFlowHistoryPhase(
          activeRuntime.db,
          profile.id,
          activeRuntime.page,
          {
            ...effectiveConfig,
            activeAccountingMonth: scrapeResult.globalData.cashFlow.month,
          },
          activeRuntime.categoryDecision,
          progress,
          async (historyMonths) => {
            const savedCounts = await runSavePhase(
              activeRuntime.db,
              profile,
              activeRuntime.page,
              scrapeResult,
              activeRuntime.categoryDecision,
              historyMonths,
              cleanupResult?.ids,
              institutionCategories,
            );
            if (cleanupResult) info("Cleaned up groups not found in MoneyForward");
            return savedCounts;
          },
        ),
      );
      await runCrawlerStep(progress, CRAWLER_STEPS.analytics, () =>
        runAnalyticsPhase(activeRuntime.db, profile.id, scrapeResult.groupDataList),
      );
    } catch (err) {
      crawlFailed = true;
      throw err;
    } finally {
      await disposeGroupScope(groupScope, crawlFailed);
    }
    const notificationStep = await progress.startStep(CRAWLER_STEPS.notification);
    const notificationFailure = await runNotificationPhase(
      scrapeResult.groupDataList,
      originalGroup,
    );
    if (notificationFailure) {
      await progress.warnStep(
        notificationStep,
        normalizeCrawlerError(notificationFailure, "notification_failed"),
      );
    } else {
      await progress.completeStep(notificationStep);
    }

    const webRefreshStep = await progress.startStep(CRAWLER_STEPS.webCacheRefresh);
    try {
      await notifyWebRefresh();
      await progress.completeStep(webRefreshStep);
    } catch (err) {
      await progress.warnStep(
        webRefreshStep,
        normalizeCrawlerError(err, "web_cache_refresh_failed"),
      );
      error("Failed to refresh web cache:", err);
    }

    await recordProfileStatus(
      profile.id,
      createProfileCompletedStatus(progress.getState(), new Date().toISOString()),
      activeRuntime.db,
    );
    info(`Completed Money Forward profile: ${profile.id}`);
  } catch (err) {
    await handleCrawlerFailure(err, runtime?.page, config);
    try {
      await recordProfileStatus(
        profile.id,
        createProfileFailedStatus(progress.getState(), err),
        runtime?.db,
      );
    } catch (statusError) {
      error(`Failed to record Money Forward profile ${profile.id} status:`, statusError);
    }
    throw err;
  } finally {
    try {
      if (runtime) {
        await runtime.browser.close();
      }
    } finally {
      closeDb();
    }
  }
}

async function recordProfileStatus(
  profileId: string,
  status: MoneyForwardProfileScrapeStatus,
  db?: Db,
): Promise<void> {
  if (db) {
    await updateMoneyForwardProfileScrapeStatus(db, profileId, status);
    return;
  }

  const ownedDb = await initDb();
  await updateMoneyForwardProfileScrapeStatus(ownedDb, profileId, status);
}
