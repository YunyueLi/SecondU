export interface TaskFinanceWeekly {
  version: 1;
  automationId: string;
  through?: string;
  currency?: string;
  journalRevision?: string;
}

export type {
  FinanceArchiveInput,
  FinanceBudget,
  FinanceConnectorRecordSource,
  FinanceCreditRecord,
  FinanceDashboard,
  FinanceDashboardInput,
  FinanceGoal,
  FinanceJournalAnalysis,
  FinanceJournalBase,
  FinanceJournalCollection,
  FinanceJournalDocument,
  FinanceJournalRate,
  FinanceJournalRecords,
  FinanceMemory,
  FinanceRecordInput,
  FinanceRecordSource,
  FinanceRecordedTotal,
  FinanceRecurring,
  FinanceRecurringTotals,
  FinanceSnapshot,
  FinanceTransaction,
  FinanceTransactionsImportInput,
  FinanceUserRecordSource,
  FinanceWatchlistRecord,
  FinanceWeeklyChange,
  FinanceWeeklyPeriod,
  FinanceWeeklyReport,
  FinanceWidgetId,
} from '../finance-journal';
