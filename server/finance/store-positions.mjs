import { randomUUID } from 'node:crypto';
import {
  baseMarker,
  currency,
  date,
  decimal,
  digest,
  fail,
  fields,
  fixed,
  fraction,
  money,
  operationKey,
  text,
} from './arithmetic.mjs';
import { POSITION_TYPES } from '../../shared/asset-taxonomy.mjs';
import { canAddNativePosition, positionsRevision } from './store-projection.mjs';

const POSITION_FIELDS = [
  'idempotencyKey',
  'accountId',
  'name',
  'symbol',
  'kind',
  'quantity',
  'costPrice',
  'recordedMarketValue',
  'currency',
  'asOf',
  'exchange',
  'note',
];
const POSITION_UPDATE_FIELDS = [
  'idempotencyKey',
  'positionId',
  'accountId',
  'expectedRevision',
  'baseMarker',
  'quantity',
  'costPrice',
  'currency',
  'asOf',
  'recordedMarketValue',
  'note',
  'accountBalance',
];

const positionKind = value => {
  if (!POSITION_TYPES.some(row => row.value === value)) fail('请选择支持的持仓类型。');
  return value;
};

export function normalizePositionValues(input, nowMs) {
  const quantity = decimal(input.quantity),
    value = money(input.recordedMarketValue);
  if (quantity === '0' && value !== '0.00') fail('零份额持仓的记录市值必须为零。');
  return {
    quantity,
    costPrice:
      input.costPrice === null || input.costPrice === undefined || input.costPrice === ''
        ? null
        : decimal(input.costPrice),
    recordedMarketValue: value,
    currency: currency(input.currency),
    asOf: date(input.asOf, nowMs),
  };
}

export function createPositionOperation(store, input) {
  fields(input, POSITION_FIELDS);
  const symbol = text(input.symbol, '产品代码', 80, true),
    exchange = input.exchange ?? null;
  if (
    (symbol && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(symbol)) ||
    (exchange !== null && !['US', 'HK', 'CN'].includes(exchange))
  )
    fail('产品代码或市场无效。');
  const normalized = {
    idempotencyKey: operationKey(input.idempotencyKey),
    accountId: text(input.accountId, '账户标识'),
    name: text(input.name, '持仓名称'),
    symbol,
    exchange,
    kind: positionKind(input.kind),
    ...normalizePositionValues(input, store.now()),
    note: text(input.note, '持仓说明', 2000, true),
  };
  return store.mutate(
    normalized.idempotencyKey,
    { operation: 'position.create', ...normalized },
    doc => {
      const account = doc.accounts.find(
        row => row.id === normalized.accountId && row.kind === 'asset',
      );
      if (!account) fail('请先选择当前空间的资产账户。', 'finance_account_not_found', 404);
      if (account.readOnly)
        fail('官方账户持仓请通过连接器同步。', 'finance_official_read_only', 409);
      if (!canAddNativePosition(account))
        fail(
          '当前账户不支持手工新增持仓，请新建本机手工账户。',
          'finance_position_create_unavailable',
          409,
        );
      if (doc.positions.length >= 5000) fail('当前空间的持仓数量已达上限。');
      const stamp = store.stamp(),
        position = {
          id: 'finance-position-' + randomUUID(),
          ...normalized,
          provider: 'manual',
          editable: true,
          createdAt: stamp,
          updatedAt: stamp,
          recordedAt: stamp,
          observationType: 'manual',
          accountBaseMarker: baseMarker(account),
          identity: symbol
            ? { symbol, currency: normalized.currency, ...(exchange ? { market: exchange } : {}) }
            : null,
        };
      delete position.idempotencyKey;
      doc.positions.push(position);
      return { positionId: position.id, accountId: account.id };
    },
  );
}

export function updatePositionOperation(store, input, { currentRevision } = {}) {
  fields(input, POSITION_UPDATE_FIELDS);
  const normalized = {
    idempotencyKey: operationKey(input.idempotencyKey),
    positionId: text(input.positionId, '持仓标识'),
    accountId: text(input.accountId, '账户标识'),
    expectedRevision: text(input.expectedRevision, '持仓版本'),
    baseMarker: text(input.baseMarker, '账户版本'),
    ...normalizePositionValues(input, store.now()),
    note: text(input.note, '更新说明', 2000),
  };
  if (input.accountBalance !== undefined) {
    fields(input.accountBalance, ['amount', 'currency', 'asOf']);
    normalized.accountBalance = {
      amount: money(input.accountBalance.amount),
      currency: currency(input.accountBalance.currency),
      asOf: date(input.accountBalance.asOf, store.now()),
    };
    if (normalized.accountBalance.asOf !== normalized.asOf)
      fail('账户与持仓须采用相同的核对日期。');
  }
  return store.mutate(
    normalized.idempotencyKey,
    { operation: 'position.update', ...normalized },
    doc => {
      const account = doc.accounts.find(
          row => row.id === normalized.accountId && row.kind === 'asset',
        ),
        position = doc.positions.find(
          row => row.id === normalized.positionId && row.accountId === normalized.accountId,
        );
      if (!account || !position) fail('持仓不存在于当前空间。', 'finance_position_not_found', 404);
      if (account.readOnly || !position.editable)
        fail('官方持仓请通过连接器同步。', 'finance_official_read_only', 409);
      if (
        normalized.expectedRevision !==
        (currentRevision ?? positionsRevision(doc.accounts, doc.positions))
      )
        fail('持仓记录已变化，请刷新后重试。', 'finance_position_revision_conflict', 409);
      if (normalized.baseMarker !== baseMarker(account))
        fail('账户记录已变化，请刷新后重试。', 'finance_position_baseline_conflict', 409);
      if (
        position.currency !== normalized.currency ||
        (normalized.accountBalance && normalized.accountBalance.currency !== account.currency)
      )
        fail('更新币种与原币记录不一致。', 'finance_currency_mismatch', 409);
      if (
        Date.parse(normalized.asOf) < Math.max(Date.parse(account.asOf), Date.parse(position.asOf))
      )
        fail('更新日期不能早于已有账户或持仓记录。', 'finance_older_observation', 409);
      const stamp = store.stamp(),
        update = { ...normalized, updateId: randomUUID(), recordedAt: stamp, applied: true };
      Object.assign(position, normalizePositionValues(normalized, store.now()), {
        updatedAt: stamp,
        recordedAt: stamp,
        updateNote: normalized.note,
        latestPositionUpdateId: update.updateId,
        observationType: 'position_update',
      });
      if (normalized.accountBalance)
        Object.assign(account, {
          ...normalized.accountBalance,
          updatedAt: stamp,
          recordedAt: stamp,
          latestUpdateId: update.updateId,
          detailCurrent: true,
        });
      position.accountBaseMarker = baseMarker(account);
      doc.positionUpdates.push(update);
      return { update };
    },
  );
}

export function importMoomooSnapshot(store, preview, method) {
  if (
    preview?.provider !== 'moomoo' ||
    preview.readOnly !== true ||
    !Array.isArray(preview.accounts) ||
    preview.accounts.length > 50
  )
    fail('官方读取结果无效。', 'finance_invalid_provider_response', 502);
  const fetchedAt = date(preview.fetchedAt, store.now()),
    accounts = [],
    positions = [];
  for (const source of preview.accounts) {
    if (typeof source.accountRef !== 'string' || !source.accountRef)
      fail('官方读取缺少账户标识。', 'finance_invalid_provider_response', 502);
    const officialMoney = value => {
      const parsed = fraction(decimal(String(value), { signed: true }));
      return fixed(parsed.n, parsed.d);
    };
    const id = 'finance-moomoo-' + digest({ method, ref: source.accountRef }).slice(0, 32),
      amount = officialMoney(source.funds?.total_assets),
      code = currency(source.funds.currency),
      suffix = source.cardSuffix || source.accountSuffix;
    const account = {
      id,
      name: `Moomoo${suffix ? ' ' + suffix : ''}`,
      kind: 'asset',
      amount,
      currency: code,
      asOf: fetchedAt,
      recordedAt: fetchedAt,
      updatedAt: fetchedAt,
      readOnly: true,
      provider: 'moomoo',
      providerMethod: method,
      providerAccountRef: source.accountRef,
      description: source.securityFirm || '',
      observationType: 'official',
      detailCurrent: true,
      readStatus: 'current',
      funds: source.funds,
      accountSuffix: source.accountSuffix,
      cardSuffix: source.cardSuffix ?? null,
      unifiedCardSuffix: source.unifiedCardSuffix ?? null,
    };
    accounts.push(account);
    if (!Array.isArray(source.positions) || source.positions.length > 5000)
      fail('官方持仓列表无效。', 'finance_invalid_provider_response', 502);
    for (const row of source.positions) {
      const code = String(row.code),
        parts = code.split('.'),
        quantity = decimal(String(row.quantity), { signed: true }),
        recordedMarketValue = row.marketValue === null ? null : officialMoney(row.marketValue);
      positions.push({
        id: id + ':' + digest(code + '|' + (row.positionSide || '')).slice(0, 20),
        accountId: id,
        name: row.name || code,
        symbol: parts.slice(1).join('.') || code,
        code,
        quoteSymbol: code,
        exchange: parts[0],
        kind: 'stock',
        currency: currency(row.currency),
        quantity,
        costPrice: row.costPrice === null ? null : decimal(String(row.costPrice), { signed: true }),
        recordedMarketValue,
        marketPrice: row.marketPrice,
        holdingPnl: row.holdingPnl,
        holdingPnlPct: row.holdingPnlPct,
        positionSide: row.positionSide || 'NONE',
        asOf: fetchedAt,
        recordedAt: fetchedAt,
        updatedAt: fetchedAt,
        editable: false,
        provider: 'moomoo',
        providerMethod: method,
        readStatus: 'current',
        observationType: 'official',
        identity: { symbol: code, currency: row.currency, market: parts[0] },
      });
    }
  }
  if (
    new Set(accounts.map(row => row.id)).size !== accounts.length ||
    new Set(positions.map(row => row.id)).size !== positions.length
  )
    fail('官方账户或持仓标识重复。', 'finance_invalid_provider_response', 502);
  // OAuth and AppKey return differently salted references. Replacing the
  // provider snapshot, rather than unioning both, prevents duplicate assets
  // when the same owner switches authentication methods.
  store.store.transaction(() => {
    const doc = store.document(),
      oldIds = new Set(doc.accounts.filter(row => row.provider === 'moomoo').map(row => row.id));
    doc.accounts = doc.accounts.filter(row => !oldIds.has(row.id)).concat(accounts);
    doc.positions = doc.positions.filter(row => !oldIds.has(row.accountId)).concat(positions);
    doc.providerSync[method] = {
      lastSyncedAt: fetchedAt,
      syncStatus: 'current',
      lastSyncError: null,
      syncedPositionCount: positions.length,
      accountIds: accounts.map(row => row.id),
    };
    store.save(doc);
  });
  return {
    synced: true,
    persisted: true,
    readOnly: true,
    fetchedAt,
    accountId: accounts[0]?.id ?? null,
    accountIds: accounts.map(row => row.id),
    positionCount: positions.length,
    readStatus: 'current',
    unifiedCardSuffix: accounts[0]?.unifiedCardSuffix ?? null,
    cardSuffix: accounts[0]?.cardSuffix ?? null,
  };
}

export function markMoomooSyncFailure(store, method, code) {
  const doc = store.document(),
    previous = doc.providerSync[method];
  if (!previous) return;
  const issue = {
    code: typeof code === 'string' ? code : 'READ_FAILED',
    message: '本次官方读取未完成，保留上次成功记录。',
  };
  doc.providerSync[method] = { ...previous, syncStatus: 'stale', lastSyncError: issue };
  for (const row of [...doc.accounts, ...doc.positions])
    if (row.provider === 'moomoo' && row.providerMethod === method) row.readStatus = 'stale';
  store.save(doc);
}
