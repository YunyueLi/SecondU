import { randomUUID } from 'node:crypto';
import { currency, date, digest, fail, fields, minor, money, text } from './arithmetic.mjs';
import {
  storageCollection,
  recordFields,
  optional,
  choose,
  journalToday,
  journalDay,
  providerIdentity,
} from './journal-normalize.mjs';

/** Trusted adapter snapshots only. The savepoint participates in the caller's
 * account/position transaction and also makes direct imports atomic. */
export function importProviderTransactions(
  journal,
  snapshot,
  { accountIds = {}, relinkedAccounts = {} } = {},
) {
  const store = journal.store;
  if (
    !snapshot ||
    snapshot.readOnly !== true ||
    snapshot.complete !== true ||
    typeof snapshot.provider !== 'string' ||
    !/^[a-z][a-z0-9_]{1,40}$/.test(snapshot.provider)
  )
    fail('连接返回的交易数据不完整。', 'finance_invalid_provider_response', 502);
  const environment = choose(snapshot.environment, ['production', 'development'], '连接环境');
  const mode = choose(snapshot.transactionMode, ['snapshot', 'none'], '交易同步范围');
  if (mode === 'none') return { created: 0, updated: 0, archived: 0 };
  if (!Array.isArray(snapshot.transactions) || snapshot.transactions.length > 50000)
    fail('连接返回的交易列表无效。', 'finance_invalid_provider_response', 502);
  if (!accountIds || typeof accountIds !== 'object' || Array.isArray(accountIds))
    fail('交易账户对应关系无效。', 'finance_account_mapping_conflict', 409);
  const entries = Object.entries(accountIds),
    mapped = new Map(
      entries.map(([ref, id]) => [text(ref, '来源账户标识', 200), text(id, '本地账户标识', 200)]),
    );
  if (
    mapped.size !== entries.length ||
    new Set(mapped.values()).size !== entries.length ||
    entries.some(([ref, id]) => mapped.get(ref) !== id)
  )
    fail('交易账户对应关系不能重复。', 'finance_account_mapping_conflict', 409);
  const provider = snapshot.provider,
    fetchedAt = new Date(date(snapshot.fetchedAt, journal.now())).toISOString(),
    today = journalToday(journal.now());
  if (!relinkedAccounts || typeof relinkedAccounts !== 'object' || Array.isArray(relinkedAccounts))
    fail('重新连接的账户对应关系无效。', 'finance_account_mapping_conflict', 409);
  const relinks = Object.entries(relinkedAccounts);
  if (
    new Set(relinks.map(([, oldRef]) => oldRef)).size !== relinks.length ||
    relinks.some(
      ([ref, oldRef]) =>
        !mapped.has(ref) ||
        typeof oldRef !== 'string' ||
        text(oldRef, '原来源账户标识', 200) !== oldRef ||
        oldRef === ref ||
        mapped.has(oldRef),
    )
  )
    fail('重新连接的账户须对应本次选择的不同来源账户。', 'finance_account_mapping_conflict', 409);
  let range = null;
  if (snapshot.transactionRange != null) {
    fields(snapshot.transactionRange, ['from', 'to']);
    range = {
      from: journalDay(snapshot.transactionRange.from),
      to: journalDay(snapshot.transactionRange.to),
    };
    if (range.from > range.to) fail('交易同步日期范围无效。', 'finance_invalid_date');
  }
  const storedTransactions = store.list(storageCollection('transactions'));
  const watermarkId = ref => digest({ provider, environment, accountRef: ref });
  const withdrawalAccounts = new Map(mapped),
    previousRefs = new Map(),
    retiredWatermarks = new Map();
  for (const [ref, accountId] of entries) {
    const current = store.get('financeJournalProviderSync', watermarkId(ref));
    if (current?.relinkedTo)
      fail(
        '此来源账户已接续到新连接，请重新读取当前连接。',
        'finance_account_mapping_conflict',
        409,
      );
    const oldRef = relinkedAccounts[ref],
      oldMark = oldRef ? store.get('financeJournalProviderSync', watermarkId(oldRef)) : null;
    if (oldMark?.relinkedTo && oldMark.relinkedTo !== ref)
      fail('原来源账户已接续到其他连接。', 'finance_account_mapping_conflict', 409);
    const aliases = new Set([
      ...(current?.previousAccountRefs ?? []),
      ...(oldRef ? [oldRef, ...(oldMark?.previousAccountRefs ?? [])] : []),
    ]);
    for (const alias of aliases) {
      if (alias === ref || mapped.has(alias))
        fail('重新连接的来源账户不能相互重叠。', 'finance_account_mapping_conflict', 409);
      const prior = store.get('financeJournalProviderSync', watermarkId(alias));
      const records = storedTransactions.filter(
        row =>
          row.source?.kind === 'connector' &&
          row.source.provider === provider &&
          row.source.environment === environment &&
          row.source.accountRef === alias,
      );
      if (
        (prior &&
          (prior.provider !== provider ||
            prior.environment !== environment ||
            prior.accountRef !== alias ||
            prior.accountId !== accountId)) ||
        (!prior && !records.length) ||
        records.some(row => row.accountId !== accountId)
      )
        fail('原交易来源与当前账户、服务商或环境不匹配。', 'finance_account_mapping_conflict', 409);
      if (
        (prior && Date.parse(prior.fetchedAt) > Date.parse(fetchedAt)) ||
        records.some(row => Date.parse(row.source.fetchedAt) > Date.parse(fetchedAt))
      )
        fail('交易报告早于原连接的上次同步，请重新读取。', 'finance_older_observation', 409);
      if (withdrawalAccounts.has(alias) && withdrawalAccounts.get(alias) !== accountId)
        fail('重新连接的来源账户不能重复使用。', 'finance_account_mapping_conflict', 409);
      withdrawalAccounts.set(alias, accountId);
      retiredWatermarks.set(alias, {
        ...prior,
        id: watermarkId(alias),
        provider,
        environment,
        accountRef: alias,
        accountId,
        fetchedAt,
        relinkedTo: ref,
      });
    }
    previousRefs.set(ref, [...aliases].sort());
  }
  const incoming = new Map(),
    byAccount = new Map(entries.map(([ref]) => [ref, []]));
  for (const row of snapshot.transactions) {
    if (!row || typeof row !== 'object')
      fail('连接返回的交易记录无效。', 'finance_invalid_provider_response', 502);
    const sourceAccountRef = text(row.accountRef, '来源账户标识', 200),
      accountId = mapped.get(sourceAccountRef);
    if (!accountId) continue;
    const source = {
      kind: 'connector',
      provider,
      environment,
      transactionRef: text(row.transactionRef, '来源交易标识', 200),
      accountRef: sourceAccountRef,
      fetchedAt,
    };
    const kind = choose(row.kind, ['expense', 'income', 'transfer'], '交易类型'),
      amount = money(row.amount, { signed: true });
    if (kind !== 'expense' && minor(amount) <= 0n) fail('收入或转账金额须大于零。');
    const occurredOn = journalDay(row.occurredOn, { future: false, today });
    if (range && (occurredOn < range.from || occurredOn > range.to))
      fail('交易日期超出服务商声明的完整范围。', 'finance_invalid_provider_response', 502);
    const record = {
      kind,
      occurredOn,
      amount,
      currency: currency(row.currency),
      merchant: optional(row.merchant, '商户名称', 300),
      category: optional(row.category, '分类', 100),
      subcategory: '',
      accountId,
      toAccountId: null,
      recurringId: null,
      recurringOccurrenceOn: null,
      note: optional(row.note, '交易说明'),
      source,
    };
    const identity = providerIdentity(source);
    if (incoming.has(identity))
      fail('连接返回了重复的交易标识。', 'finance_provider_transaction_duplicate', 502);
    incoming.set(identity, record);
    byAccount.get(sourceAccountRef).push(record);
  }
  // Account-scoped watermarks include successful empty snapshots and unchanged
  // rereads, so delayed responses cannot restore already withdrawn transactions.
  const watermarks = entries.map(([ref, accountId]) => {
    const id = digest({ provider, environment, accountRef: ref }),
      previous = store.get('financeJournalProviderSync', id);
    const fingerprint = digest({
      accountId,
      range,
      transactions: byAccount
        .get(ref)
        .map(row => ({ ...row, source: { ...row.source, fetchedAt: null } }))
        .sort((a, b) => a.source.transactionRef.localeCompare(b.source.transactionRef)),
    });
    if (previous && Date.parse(previous.fetchedAt) > Date.parse(fetchedAt))
      fail('交易报告早于上次成功同步，请重新读取。', 'finance_older_observation', 409);
    if (previous?.fetchedAt === fetchedAt && previous.fingerprint !== fingerprint)
      fail('同一时刻的交易报告内容不一致，请重新读取。', 'finance_provider_snapshot_conflict', 409);
    return {
      id,
      provider,
      environment,
      accountRef: ref,
      accountId,
      fetchedAt,
      fingerprint,
      ...(previousRefs.get(ref).length ? { previousAccountRefs: previousRefs.get(ref) } : {}),
    };
  });
  const writes = [],
    stamp = journal.stamp(),
    result = { created: 0, updated: 0, archived: 0 };
  for (const [identity, normalized] of incoming) {
    const id = 'finance-provider-transaction-' + identity,
      previous = store.get(storageCollection('transactions'), id);
    if (
      previous &&
      (previous.source?.kind !== 'connector' ||
        providerIdentity(previous.source) !== identity ||
        previous.accountId !== normalized.accountId)
    )
      fail('交易来源与当前账户对应关系不匹配。', 'finance_account_mapping_conflict', 409);
    if (previous && Date.parse(previous.source.fetchedAt) > Date.parse(fetchedAt))
      fail('交易报告早于现有记录。', 'finance_older_observation', 409);
    const unchanged =
      previous &&
      !previous.archived &&
      recordFields.transactions.every(field => previous[field] === normalized[field]);
    if (unchanged) continue;
    const record = {
      ...normalized,
      id,
      revision: (previous?.revision ?? 0) + 1,
      archived: false,
      createdAt: previous?.createdAt ?? stamp,
      updatedAt: stamp,
    };
    writes.push({
      previous,
      record,
      operation: previous
        ? previous.archived
          ? 'provider_restore'
          : 'provider_update'
        : 'provider_import',
    });
    result[previous ? 'updated' : 'created']++;
  }
  if (range) {
    for (const previous of storedTransactions) {
      const source = previous.source;
      if (
        previous.archived ||
        source?.kind !== 'connector' ||
        source.provider !== provider ||
        source.environment !== environment ||
        withdrawalAccounts.get(source.accountRef) !== previous.accountId ||
        previous.occurredOn < range.from ||
        previous.occurredOn > range.to ||
        incoming.has(providerIdentity(source))
      )
        continue;
      if (Date.parse(source.fetchedAt) > Date.parse(fetchedAt))
        fail('交易报告早于现有记录。', 'finance_older_observation', 409);
      writes.push({
        previous,
        record: {
          ...previous,
          source: { ...source, fetchedAt },
          revision: previous.revision + 1,
          archived: true,
          updatedAt: stamp,
        },
        operation: 'provider_withdraw',
      });
      result.archived++;
    }
  }
  const savepoint = 'finance_provider_' + randomUUID().replaceAll('-', '');
  store.db.exec(`SAVEPOINT ${savepoint}`);
  try {
    for (const { previous, record, operation } of writes)
      journal.retain('transactions', previous, record, operation);
    for (const watermark of retiredWatermarks.values())
      store.put('financeJournalProviderSync', watermark);
    for (const watermark of watermarks) store.put('financeJournalProviderSync', watermark);
    store.db.exec(`RELEASE SAVEPOINT ${savepoint}`);
    return result;
  } catch (error) {
    store.db.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
    store.db.exec(`RELEASE SAVEPOINT ${savepoint}`);
    throw error;
  }
}
