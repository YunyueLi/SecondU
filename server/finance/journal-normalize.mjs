import { financeQuoteDefinition } from './market.mjs';
import { isRecurringOccurrence } from './recurrence.mjs';
import { currency, digest, fail, fields, minor, money, operationKey, text } from './arithmetic.mjs';

export const FINANCE_WIDGET_IDS = Object.freeze([
  'net-worth',
  'spend-by-category',
  'spend-this-month',
  'upcoming-payments',
  'subscriptions',
  'bills',
  'portfolio-distribution',
  'market-update',
  'credit-score',
  'transactions',
  'goals',
  'budgets',
  'memories',
]);
export const FINANCE_JOURNAL_COLLECTIONS = Object.freeze([
  'transactions',
  'recurring',
  'creditRecords',
  'goals',
  'budgets',
  'memories',
  'watchlist',
]);
export const storageCollection = collection => `financeJournal:${collection}`;
export const controls = ['id', 'expectedRevision', 'idempotencyKey', 'source'];
export const recordFields = {
  transactions: [
    'kind',
    'occurredOn',
    'amount',
    'currency',
    'merchant',
    'category',
    'subcategory',
    'accountId',
    'toAccountId',
    'recurringId',
    'recurringOccurrenceOn',
    'note',
  ],
  recurring: [
    'kind',
    'name',
    'amount',
    'currency',
    'anchorDate',
    'endDate',
    'frequency',
    'interval',
    'accountId',
    'category',
    'subcategory',
    'note',
  ],
  creditRecords: ['score', 'min', 'max', 'provider', 'model', 'asOf', 'factors', 'note'],
  goals: ['name', 'targetAmount', 'currentAmount', 'currency', 'targetDate', 'description'],
  budgets: ['name', 'month', 'amount', 'currency', 'category', 'subcategory', 'accountIds'],
  memories: ['text', 'kind'],
  watchlist: ['symbol', 'exchange', 'currency', 'kind', 'name'],
};
export const defaultDashboard = () => ({
  revision: 0,
  enabled: [
    'net-worth',
    'spend-by-category',
    'spend-this-month',
    'upcoming-payments',
    'portfolio-distribution',
    'market-update',
  ],
  order: [...FINANCE_WIDGET_IDS],
  updatedAt: null,
});
export const optional = (value, label, max = 2000) => text(value ?? '', label, max, true);
export const choose = (value, allowed, label) => {
  if (!allowed.includes(value)) fail(`${label}无效。`);
  return value;
};
export const integer = (value, label, min = 0, max = 1_000_000_000) => {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail(`${label}无效。`);
  return value;
};
export const validCollection = collection =>
  choose(collection, FINANCE_JOURNAL_COLLECTIONS, '财务记录类型');
export const journalToday = (now = Date.now()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(Number(now)));

export function journalDay(value, { future = true, today = journalToday() } = {}) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    fail('日期须为 YYYY-MM-DD。', 'finance_invalid_date');
  const stamp = Date.parse(value + 'T00:00:00Z');
  if (
    !Number.isFinite(stamp) ||
    new Date(stamp).toISOString().slice(0, 10) !== value ||
    (!future && value > today)
  )
    fail('记录日期无效或晚于当前日期。', 'finance_invalid_date');
  return value;
}

export function journalMonth(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}$/.test(value))
    fail('月份须为 YYYY-MM。', 'finance_invalid_date');
  journalDay(value + '-01');
  return value;
}

export function sourceOf(value = { kind: 'manual' }) {
  if (value?.kind === 'manual') {
    fields(value, ['kind']);
    return { kind: 'manual' };
  }
  if (value?.kind === 'connector') fail('服务商来源只能由连接同步写入。', 'finance_invalid_source');
  fields(value, ['kind', 'fileName', 'fileHash', 'row', 'batchId']);
  if (value.kind !== 'import')
    fail('财务记录来源须为手工记录或文件导入。', 'finance_invalid_source');
  const fileName = text(value.fileName, '原文件名称', 255),
    fileHash = value.fileHash;
  if (/[\\/]/.test(fileName) || typeof fileHash !== 'string' || !/^[a-f0-9]{64}$/i.test(fileHash))
    fail('导入来源需要原文件名及 SHA-256 校验值。', 'finance_invalid_source');
  return {
    kind: 'import',
    fileName,
    fileHash: fileHash.toLowerCase(),
    row: integer(value.row, '原文件行号', 1, 10_000_000),
    batchId: operationKey(value.batchId),
  };
}

export function accountRef(value, accounts) {
  if (value === undefined || value === null || value === '') return null;
  const id = text(value, '账户标识');
  if (!accounts.some(row => row.id === id))
    fail('关联账户不在当前空间。', 'finance_account_not_found', 404);
  return id;
}

export const importIdentity = source =>
  source?.kind === 'import' ? `${source.fileHash}:${source.row}` : null;
export const providerIdentity = source =>
  digest({
    provider: source.provider,
    environment: source.environment,
    accountRef: source.accountRef,
    transactionRef: source.transactionRef,
  });
export const providerReadOnly = record => {
  if (record?.source?.kind === 'connector')
    fail('此交易由服务商同步，请在来源账户更正后重新同步。', 'finance_official_read_only', 409);
};

export function normalizeJournalRecord(
  store,
  now,
  collection,
  input,
  { accounts = [], previous } = {},
) {
  fields(input, [...controls, ...recordFields[collection]]);
  const source = sourceOf(input.source ?? previous?.source);
  if (previous && digest(previous.source) !== digest(source))
    fail('原始来源不可改写；请保留来源并修订记录内容。', 'finance_source_immutable', 409);
  const today = journalToday(now()),
    code =
      collection === 'creditRecords' || collection === 'memories' ? null : currency(input.currency);
  if (collection === 'transactions') {
    const kind = choose(input.kind, ['expense', 'income', 'transfer'], '交易类型'),
      amount = money(input.amount, { signed: true });
    if (kind !== 'expense' && minor(amount) <= 0n) fail('收入或转账金额须大于零。');
    const accountId = accountRef(input.accountId, accounts),
      toAccountId = accountRef(input.toAccountId, accounts);
    if (toAccountId && (kind !== 'transfer' || toAccountId === accountId))
      fail('转入账户须不同于转出账户，且仅用于转账记录。');
    const recurringId = input.recurringId ? text(input.recurringId, '账单标识') : null;
    const recurringOccurrenceOn = input.recurringOccurrenceOn
      ? journalDay(input.recurringOccurrenceOn)
      : null;
    if (Boolean(recurringId) !== Boolean(recurringOccurrenceOn))
      fail('关联账单时须同时提供账单标识及本期日期。');
    if (recurringId) {
      const recurring = store.get(storageCollection('recurring'), recurringId);
      if (!recurring) fail('关联账单不在当前空间。', 'finance_recurring_not_found', 404);
      if (kind !== (recurring.kind === 'income' ? 'income' : 'expense'))
        fail('交易类型与关联账单不一致。');
      if (recurring.currency !== code)
        fail('关联付款的原币须与账单一致。', 'finance_currency_mismatch', 409);
      if (!isRecurringOccurrence(recurring, recurringOccurrenceOn))
        fail('关联日期不是该账单的有效期次。', 'finance_recurring_occurrence_invalid');
    }
    return {
      kind,
      occurredOn: journalDay(input.occurredOn, { future: false, today }),
      amount,
      currency: code,
      merchant: optional(input.merchant, '商户名称', 300),
      category: optional(input.category, '分类', 100),
      subcategory: optional(input.subcategory, '子分类', 100),
      accountId,
      toAccountId,
      recurringId,
      recurringOccurrenceOn,
      note: optional(input.note, '交易说明'),
      source,
    };
  }
  if (collection === 'recurring') {
    const anchorDate = journalDay(input.anchorDate),
      endDate = input.endDate ? journalDay(input.endDate) : null;
    if (input.kind === 'income' && minor(money(input.amount)) <= 0n) fail('计划收入金额须大于零。');
    if (endDate && endDate < anchorDate) fail('结束日期不能早于首期日期。');
    return {
      kind: choose(input.kind, ['bill', 'subscription', 'income'], '循环记录类型'),
      name: text(input.name, '名称', 300),
      amount: money(input.amount),
      currency: code,
      anchorDate,
      endDate,
      frequency: choose(
        input.frequency,
        ['once', 'weekly', 'monthly', 'quarterly', 'yearly'],
        '账单周期',
      ),
      interval: integer(input.interval ?? 1, '周期间隔', 1, 120),
      accountId: accountRef(input.accountId, accounts),
      category: optional(input.category, '分类', 100),
      subcategory: optional(input.subcategory, '子分类', 100),
      note: optional(input.note, '账单说明'),
      source,
    };
  }
  if (collection === 'creditRecords') {
    const min = integer(input.min, '量表最低分'),
      max = integer(input.max, '量表最高分'),
      score = integer(input.score, '信用分');
    if (max <= min || score < min || score > max) fail('信用分须在所填写的量表范围内。');
    const factors = input.factors ?? [];
    if (!Array.isArray(factors) || factors.length > 6) fail('信用报告因素最多六项。');
    return {
      score,
      min,
      max,
      provider: text(input.provider, '报告机构', 200),
      model: text(input.model, '评分模型或量表名称', 200),
      asOf: journalDay(input.asOf, { future: false, today }),
      factors: factors.map(item => {
        fields(item, ['name', 'value']);
        return {
          name: text(item.name, '因素名称', 100),
          value: text(item.value, '报告中的因素值', 500),
        };
      }),
      note: optional(input.note, '信用报告说明'),
      source,
    };
  }
  if (collection === 'goals') {
    const targetAmount = money(input.targetAmount);
    if (minor(targetAmount) <= 0n) fail('目标金额须大于零。');
    return {
      name: text(input.name, '目标名称', 300),
      targetAmount,
      currentAmount:
        input.currentAmount === undefined ||
        input.currentAmount === null ||
        input.currentAmount === ''
          ? null
          : money(input.currentAmount),
      currency: code,
      targetDate: input.targetDate ? journalDay(input.targetDate) : null,
      description: optional(input.description, '目标说明'),
      source,
    };
  }
  if (collection === 'budgets') {
    const ids = input.accountIds ?? [];
    if (!Array.isArray(ids) || ids.length > 500) fail('预算账户范围无效。');
    const accountIds = ids.map(value => accountRef(value, accounts));
    if (accountIds.some(id => !id) || new Set(accountIds).size !== accountIds.length)
      fail('预算账户范围不能重复或为空。');
    return {
      name: text(input.name, '预算名称', 300),
      month: journalMonth(input.month),
      amount: money(input.amount),
      currency: code,
      category: optional(input.category, '分类', 100),
      subcategory: optional(input.subcategory, '子分类', 100),
      accountIds,
      source,
    };
  }
  if (collection === 'watchlist') {
    if (source.kind !== 'manual')
      fail('自选证券须由本人明确添加。', 'finance_watchlist_manual_only');
    const exchange = choose(input.exchange, ['US', 'HK', 'CN'], '证券市场'),
      kind = choose(input.kind, ['stock', 'etf', 'fund'], '证券类型');
    const rawSymbol = text(input.symbol, '证券代码', 80).toUpperCase(),
      prefix = /^(US|HK|CN)\.(.+)$/.exec(rawSymbol);
    if (prefix && prefix[1] !== exchange)
      fail('证券代码前缀与所选市场不一致。', 'finance_watchlist_identity_invalid');
    const symbol = prefix ? prefix[2] : rawSymbol,
      name = text(input.name, '证券名称', 200);
    const quote = financeQuoteDefinition({ symbol, exchange, currency: code, kind, name });
    if (quote.provider === 'unmapped')
      fail('当前不支持此市场、代码、币种与产品类型组合。', 'finance_watchlist_identity_invalid');
    return {
      symbol: quote.symbol,
      exchange,
      currency: code,
      kind,
      name,
      quoteId: quote.id,
      source,
    };
  }
  if (source.kind !== 'manual')
    fail('财务记忆须由本人明确保存。', 'finance_memory_requires_confirmation');
  return {
    text: text(input.text, '财务记忆', 5000),
    kind: choose(input.kind, ['preference', 'goal', 'constraint', 'note'], '财务记忆类型'),
    source,
  };
}
