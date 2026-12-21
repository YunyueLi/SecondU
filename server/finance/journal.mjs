import { randomUUID } from 'node:crypto';
import {
  currency,
  digest,
  fail,
  fields,
  money,
  operationKey,
  text,
  valuation,
} from './arithmetic.mjs';
import {
  FINANCE_WIDGET_IDS,
  FINANCE_JOURNAL_COLLECTIONS,
  storageCollection,
  controls,
  recordFields,
  defaultDashboard,
  integer,
  validCollection,
  journalToday,
  journalDay,
  journalMonth,
  importIdentity,
  providerReadOnly,
  normalizeJournalRecord,
} from './journal-normalize.mjs';
import { importProviderTransactions as syncProviderTransactions } from './journal-provider-sync.mjs';

export { FINANCE_WIDGET_IDS, FINANCE_JOURNAL_COLLECTIONS, journalToday, journalDay, journalMonth };

/** Stored independently from account/position balances. Every edit has a retained revision. */
export class FinanceJournal {
  constructor(store, { now = () => Date.now() } = {}) {
    this.store = store;
    this.now = now;
  }
  stamp() {
    return new Date(Number(this.now())).toISOString();
  }
  read() {
    const doc = { version: 1 };
    for (const collection of [...FINANCE_JOURNAL_COLLECTIONS, 'snapshots']) {
      doc[collection] = this.store
        .list(storageCollection(collection))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    }
    doc.dashboard = this.store.get('meta', 'financeDashboard')?.value ?? defaultDashboard();
    return { ...doc, revision: digest(doc) };
  }
  mutate(key, input, change) {
    const fingerprint = digest(input),
      prior = this.store.get('financeJournalOperations', key);
    if (prior) {
      if (prior.fingerprint !== fingerprint)
        fail('此更新标识已用于其他财务记录，请重新操作。', 'finance_idempotency_conflict', 409);
      return { ...prior.result, replayed: true };
    }
    return this.store.transaction(() => {
      const result = change();
      this.store.put('financeJournalOperations', {
        id: key,
        fingerprint,
        result,
        createdAt: this.stamp(),
      });
      return { ...result, replayed: false };
    });
  }
  retain(collection, before, after, operation) {
    this.store.put(storageCollection(collection), after);
    this.store.put('financeJournalHistory', {
      id: 'finance-journal-change-' + randomUUID(),
      collection,
      recordId: after.id,
      operation,
      before,
      after,
      recordedAt: this.stamp(),
    });
  }
  normalize(collection, input, options) {
    return normalizeJournalRecord(this.store, this.now, collection, input, options);
  }
  prepareRecord(collection, input) {
    validCollection(collection);
    fields(input, [...controls, ...recordFields[collection]]);
    const key = operationKey(input.idempotencyKey),
      id =
        input.id === undefined || input.id === null || input.id === ''
          ? null
          : text(input.id, '记录标识');
    integer(input.expectedRevision, '记录版本');
    return { key, id };
  }
  commitRecord(collection, input, { accounts = [] } = {}) {
    const { id } = this.prepareRecord(collection, input),
      previous = id ? this.store.get(storageCollection(collection), id) : null;
    if (id && !previous) fail('财务记录不在当前空间。', 'finance_journal_not_found', 404);
    providerReadOnly(previous);
    if (input.expectedRevision !== (previous?.revision ?? 0))
      fail('财务记录已变化，请刷新后再保存。', 'finance_journal_revision_conflict', 409);
    const normalized = this.normalize(collection, input, { accounts, previous });
    if (
      collection === 'watchlist' &&
      this.store
        .list(storageCollection(collection))
        .some(
          row =>
            row.id !== id &&
            row.exchange === normalized.exchange &&
            row.symbol === normalized.symbol &&
            row.currency === normalized.currency,
        )
    )
      fail('此证券已在自选记录中；如已归档，请恢复原记录。', 'finance_watchlist_duplicate', 409);
    const imported = !id && importIdentity(normalized.source);
    const importKey = imported
      ? digest({ collection, source: importIdentity(normalized.source) })
      : null;
    const importFingerprint = imported
      ? digest({
          ...normalized,
          source: {
            kind: 'import',
            fileHash: normalized.source.fileHash,
            row: normalized.source.row,
          },
        })
      : null;
    if (importKey) {
      const prior = this.store.get('financeJournalImports', importKey);
      if (prior) {
        if (prior.fingerprint !== importFingerprint)
          fail(
            `原文件第 ${normalized.source.row} 行已按不同内容导入，请打开原记录修订。`,
            'finance_import_source_conflict',
            409,
          );
        return {
          record: this.store.require(storageCollection(collection), prior.recordId),
          deduplicated: true,
        };
      }
    }
    const stamp = this.stamp(),
      record = {
        ...normalized,
        id: id ?? `finance-${collection}-` + randomUUID(),
        revision: (previous?.revision ?? 0) + 1,
        archived: previous?.archived ?? false,
        createdAt: previous?.createdAt ?? stamp,
        updatedAt: stamp,
      };
    this.retain(collection, previous, record, previous ? 'update' : 'create');
    if (importKey)
      this.store.put('financeJournalImports', {
        id: importKey,
        recordId: record.id,
        fingerprint: importFingerprint,
      });
    return { record };
  }
  saveRecord(collection, input, { accounts = [] } = {}) {
    const { key } = this.prepareRecord(collection, input);
    return this.mutate(key, { operation: 'record.save', collection, input }, () =>
      this.commitRecord(collection, input, { accounts }),
    );
  }
  importTransactions(input, { accounts = [] } = {}) {
    fields(input, ['idempotencyKey', 'transactions']);
    const key = operationKey(input.idempotencyKey);
    if (
      !Array.isArray(input.transactions) ||
      !input.transactions.length ||
      input.transactions.length > 2000
    )
      fail('每次导入须包含 1 至 2000 条交易。', 'finance_import_limit');
    return this.mutate(key, { operation: 'transactions.import', input }, () => {
      let createdCount = 0,
        deduplicatedCount = 0;
      const recordIds = [];
      for (const row of input.transactions) {
        if (row?.id || row?.expectedRevision !== 0 || row?.source?.kind !== 'import')
          fail('批量导入只接受带原文件来源的新交易记录。', 'finance_import_invalid_row');
        const result = this.commitRecord('transactions', row, { accounts });
        if (result.deduplicated) deduplicatedCount++;
        else createdCount++;
        recordIds.push(result.record.id);
      }
      return { createdCount, deduplicatedCount, recordIds };
    });
  }
  importProviderTransactions(snapshot, options) {
    return syncProviderTransactions(this, snapshot, options);
  }
  archiveRecord(collection, input) {
    validCollection(collection);
    fields(input, ['id', 'expectedRevision', 'idempotencyKey', 'archived']);
    const key = operationKey(input.idempotencyKey),
      id = text(input.id, '记录标识');
    integer(input.expectedRevision, '记录版本', 1);
    if (typeof input.archived !== 'boolean') fail('归档状态无效。');
    return this.mutate(key, { operation: 'record.archive', collection, input }, () => {
      const previous = this.store.get(storageCollection(collection), id);
      if (!previous) fail('财务记录不在当前空间。', 'finance_journal_not_found', 404);
      providerReadOnly(previous);
      if (previous.revision !== input.expectedRevision)
        fail('财务记录已变化，请刷新后再操作。', 'finance_journal_revision_conflict', 409);
      const record = {
        ...previous,
        revision: previous.revision + 1,
        archived: input.archived,
        updatedAt: this.stamp(),
      };
      this.retain(collection, previous, record, input.archived ? 'archive' : 'restore');
      return { record };
    });
  }
  capture(state, input) {
    fields(input, ['idempotencyKey']);
    const key = operationKey(input.idempotencyKey);
    return this.mutate(key, { operation: 'snapshot.capture', input }, () => {
      if (!Array.isArray(state?.accounts) || !Array.isArray(state?.liabilities) || !state.revision)
        fail('账户状态尚未完整返回，无法保存快照。', 'finance_snapshot_state_invalid', 409);
      if (!state.accounts.length && !state.liabilities.length)
        fail('当前没有账户记录可保存为净资产快照。', 'finance_snapshot_empty', 409);
      const code = currency(
        state.metadata?.onboarding?.displayCurrency ??
          state.valuation?.currency ??
          state.valuation?.baseCurrency,
      );
      const rows = (records, kind) =>
        records.map(row => ({
          id: text(row.id, '账户标识'),
          name: text(row.name, '账户名称'),
          kind,
          currency: currency(row.currency),
          amount: money(row.amount, { signed: true }),
          asOf: typeof row.asOf === 'string' ? row.asOf : '',
        }));
      const assets = rows(state.accounts, 'asset'),
        liabilities = rows(state.liabilities, 'liability');
      const converted = valuation(
          assets,
          liabilities,
          code,
          state.valuation?.rates ?? state.market?.rates ?? [],
        ),
        stamp = this.stamp();
      const snapshot = {
        id: 'finance-snapshot-' + randomUUID(),
        revision: 1,
        archived: false,
        createdAt: stamp,
        updatedAt: stamp,
        capturedAt: stamp,
        date: journalToday(this.now()),
        timeZone: 'Asia/Shanghai',
        currency: code,
        sourceRevision: String(state.revision),
        basis: 'recorded_balances_at_capture_fx',
        accounts: [...assets, ...liabilities],
        scope: {
          accountIds: assets.map(row => row.id),
          liabilityIds: liabilities.map(row => row.id),
          archivedAccountIds: (state.archivedAccounts ?? []).map(row => row.id),
        },
        valuation: {
          assets: converted.assets,
          liabilities: converted.liabilities,
          net: converted.net,
          complete: converted.complete,
          unconvertedCurrencies: converted.unconvertedCurrencies,
          rates: converted.rates,
        },
      };
      this.store.put(storageCollection('snapshots'), snapshot);
      return { snapshot };
    });
  }
  saveDashboard(input) {
    fields(input, ['enabled', 'order', 'expectedRevision', 'idempotencyKey']);
    const key = operationKey(input.idempotencyKey);
    integer(input.expectedRevision, '布局版本');
    for (const name of ['enabled', 'order'])
      if (
        !Array.isArray(input[name]) ||
        input[name].some(id => !FINANCE_WIDGET_IDS.includes(id)) ||
        new Set(input[name]).size !== input[name].length
      )
        fail('总览组件设置无效。');
    if (input.order.length !== FINANCE_WIDGET_IDS.length) fail('总览排序须包含全部可选组件。');
    return this.mutate(key, { operation: 'dashboard.save', input }, () => {
      const previous = this.store.get('meta', 'financeDashboard')?.value ?? defaultDashboard();
      if (previous.revision !== input.expectedRevision)
        fail('总览布局已变化，请刷新后再保存。', 'finance_journal_revision_conflict', 409);
      const dashboard = {
        revision: previous.revision + 1,
        enabled: [...input.enabled],
        order: [...input.order],
        updatedAt: this.stamp(),
      };
      this.store.setMeta('financeDashboard', dashboard);
      return { dashboard };
    });
  }
}
