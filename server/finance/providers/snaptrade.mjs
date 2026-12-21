import { createHmac } from 'node:crypto';
import {
  fail,
  incomplete,
  object,
  array,
  optionalDecimal,
  preciseDecimal,
  product,
  requiredText,
  identifier,
  currency,
  isoDate,
  credentials,
  requestJson,
  unique,
} from './broker-common.mjs';

const SNAPTRADE_BASE = 'https://api.snaptrade.com';

export async function readSnapTrade(config, context) {
  const { clientId, consumerKey } = credentials(config, ['clientId', 'consumerKey']);
  const secrets = [clientId, consumerKey];
  // Latest official TypeScript SDK 13.1.11 signs the canonical root path and
  // encodeURI(consumerKey); old guide examples still show the retired /api/v1 prefix.
  const get = path => {
    const query = new URLSearchParams({
      clientId,
      timestamp: String(Math.floor(context.now() / 1000)),
    }).toString();
    const signature = createHmac('sha256', encodeURI(consumerKey))
      .update(JSON.stringify({ content: null, path, query }))
      .digest('base64');
    return requestJson(`${SNAPTRADE_BASE}${path}?${query}`, { Signature: signature }, context);
  };
  const response = await get('/accounts/all');
  const rows = array(response?.results);
  if (!rows.length)
    fail(
      'finance_provider_no_accounts',
      'SnapTrade 尚未返回已连接账户，请先在其个人控制台连接机构。',
      409,
    );
  // Account and position endpoints intentionally retain cached data after a
  // connection is disabled. Check the authenticated connection list before
  // treating any of those cached values as a successfully connected snapshot.
  // Deleted connections are absent from /authorizations; do not accept orphaned
  // accounts from the daily /accounts/all cache.
  const connections = array(await get('/authorizations'));
  for (const connection of connections) {
    if (!object(connection)) incomplete();
    identifier(connection.id, secrets);
    if (typeof connection.disabled !== 'boolean') incomplete();
  }
  unique(connections, 'id');
  const connectionsById = new Map(connections.map(connection => [connection.id, connection]));
  for (const row of rows) {
    if (!object(row)) incomplete();
    const connection = connectionsById.get(identifier(row.connection_id, secrets));
    if (!connection)
      fail(
        'finance_provider_connection_unavailable',
        'SnapTrade 账户的机构连接已移除或无法确认，请在 SnapTrade 中重新连接。',
        409,
      );
    if (connection.disabled)
      fail(
        'finance_provider_connection_disabled',
        'SnapTrade 的机构授权已失效；缓存余额未导入，请先在 SnapTrade 中重新授权。',
        409,
      );
  }
  const accounts = [],
    positions = [];
  for (const row of rows) {
    if (!object(row)) incomplete();
    if (!['investment', 'deposit', 'line_of_credit', 'annuity'].includes(row.kind)) incomplete();
    if (row.kind === 'investment' && row.is_paper !== false)
      fail(
        'finance_provider_environment',
        '此连接仅支持可确认的实盘账户，模拟账户不能导入真实资产。',
        409,
      );
    const accountRef = identifier(row.id, secrets);
    const net = preciseDecimal(row.net_value?.amount);
    const liability = row.kind === 'line_of_credit';
    if (liability && net !== '0' && !net.startsWith('-'))
      fail('finance_provider_incomplete', '授信账户返回了正净值，无法直接作为欠款导入。');
    const asOf = isoDate(row.sync_status?.balances);
    const name = requiredText(row.display_name || 'SnapTrade 账户', secrets);
    const suffix = row.masked_account_number
      ? requiredText(row.masked_account_number, secrets, 100).slice(-4)
      : undefined;
    accounts.push({
      accountRef,
      name,
      kind: liability ? 'liability' : 'asset',
      ...(liability
        ? { liabilityType: 'other' }
        : {
            assetType:
              row.kind === 'deposit' ? 'cash' : row.kind === 'annuity' ? 'insurance' : 'investment',
          }),
      amount: liability ? net.replace(/^-/, '') : net,
      currency: currency(row.net_value?.currency),
      asOf,
      ...(suffix ? { accountSuffix: suffix } : {}),
      sourceName: 'SnapTrade Personal（每日账户快照）',
    });
    if (row.kind !== 'investment') continue;
    const holdings = await get(`/accounts/${encodeURIComponent(accountRef)}/positions/all`);
    const positionAsOf = isoDate(holdings?.data_freshness?.as_of);
    for (const position of array(holdings?.results)) {
      if (!object(position)) incomplete();
      const instrument = position.instrument;
      const id = identifier(instrument?.id, secrets);
      const symbol = requiredText(instrument?.symbol, secrets, 100);
      const quantity = preciseDecimal(position.units);
      const marketPrice = optionalDecimal(position.price);
      const kind =
        {
          stock: 'stock',
          adr: 'stock',
          etf: 'etf',
          mutualfund: 'fund',
          cef: 'fund',
          bond: 'bond',
          option: 'option',
          future_option: 'option',
          future: 'futures',
          crypto: 'crypto',
        }[instrument.kind] || 'other';
      let marketValue = null;
      if (
        marketPrice !== null &&
        ['stock', 'adr', 'etf', 'mutualfund', 'cef', 'crypto'].includes(instrument.kind)
      )
        marketValue = product(quantity, marketPrice);
      if (marketPrice !== null && instrument.kind === 'option' && instrument.multiplier != null)
        marketValue = product(quantity, marketPrice, preciseDecimal(instrument.multiplier));
      // Futures, bonds, CFDs and unknown instruments can have price units or
      // settlement rules that make quantity * price an invalid asset value.
      positions.push({
        positionRef: `${accountRef}:${id}`,
        accountRef,
        name: requiredText(instrument.description || symbol, secrets),
        symbol,
        kind,
        currency: currency(position.currency || instrument.currency),
        quantity,
        costPrice: optionalDecimal(position.cost_basis),
        marketPrice,
        marketValue,
        asOf: positionAsOf,
        ...(instrument.exchange
          ? { exchange: requiredText(instrument.exchange, secrets, 60) }
          : {}),
      });
    }
  }
  unique(accounts, 'accountRef');
  unique(positions, 'positionRef');
  return { accounts, positions };
}
