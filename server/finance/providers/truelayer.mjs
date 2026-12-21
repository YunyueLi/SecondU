import { setTimeout as delay } from 'node:timers/promises';
import { fail } from '../arithmetic.mjs';
import {
  PAGE_LIMIT,
  invalid,
  required,
  environment,
  identifier,
  string,
  currency,
  list,
  unique,
  abs,
  minorAmount,
  date,
  countries,
  publicRedirect,
  jsonRequest,
  snapshot,
  authorization,
  authorizedConfig,
} from './bank-common.mjs';

async function trueLayer(config, options) {
  const sandbox = environment('truelayer', config) === 'sandbox',
    suffix = sandbox ? 'truelayer-sandbox.com' : 'truelayer.com';
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: required(config.clientId, 'Client ID'),
    client_secret: required(config.clientSecret, 'Client Secret'),
    scope: 'data',
  });
  const token = await jsonRequest(
    `https://auth.${suffix}/connect/token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    },
    options,
  );
  if (!token.access_token || token.token_type?.toLowerCase() !== 'bearer') invalid();
  return (path, { body, connectionId } = {}) => {
    if (
      !/^\/v3\/(?:data-connections|connected-accounts(?:\/[^/]+\/(?:balance|transactions\/requests(?:\/[^/]+)?))?)$/.test(
        path.split('?')[0],
      )
    )
      invalid();
    return jsonRequest(
      `https://api.${suffix}${path}`,
      {
        method: body ? 'POST' : 'GET',
        headers: {
          Authorization: 'Bearer ' + token.access_token,
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(connectionId ? { 'Connection-Id': connectionId } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      },
      options,
    );
  };
}

function connectedAccounts(data) {
  const rows = unique(list(data.items), a => identifier(a.id));
  if (!data.pagination || data.pagination.next_cursor || rows.length >= 50)
    fail(
      'TrueLayer 当前账户分页尚未开放，无法确认账户列表完整。',
      'finance_provider_incomplete_pagination',
      422,
    );
  if (!rows.length) fail('本次授权没有可读取账户。', 'finance_provider_no_accounts', 409);
  if (rows.some(row => row.type !== 'account'))
    fail('TrueLayer Data v3 尚未完整支持此账户类型。', 'finance_provider_account_unsupported', 422);
  return rows;
}

export async function readTrueLayer(config, options) {
  const auth = authorization('truelayer', config),
    call = await trueLayer(config, options),
    out = snapshot('truelayer', config, options.now),
    connectionId = auth.connectionId;
  for (const account of connectedAccounts(await call('/v3/connected-accounts', { connectionId }))) {
    const ref = identifier(account.id),
      base = '/v3/connected-accounts/' + encodeURIComponent(ref),
      balance = await call(base + '/balance', { connectionId });
    if (balance.currency !== account.currency) invalid();
    const suffix =
      list(account.account_identifiers)
        .map(v => v.account_number || v.iban)
        .find(Boolean)
        ?.slice(-4) || '';
    out.accounts.push({
      accountRef: ref,
      name:
        (account.account_type === 'savings' ? '储蓄账户' : '银行账户') +
        (suffix ? ' · ' + suffix : ''),
      kind: 'asset',
      assetType: 'cash',
      amount: minorAmount(balance.current_balance_in_minor, balance.currency),
      currency: currency(balance.currency),
      asOf: out.fetchedAt,
      accountSuffix: suffix,
      sourceName: 'TrueLayer',
    });
    let cursor;
    const seen = new Set(),
      cursors = new Set();
    for (let page = 0; page < PAGE_LIMIT; page++) {
      const created = await call(base + '/transactions/requests', {
        connectionId,
        body: { ...out.transactionRange, page_size: 500, ...(cursor ? { cursor } : {}) },
      });
      const requestId = identifier(created.id);
      if (created.status !== 'pending') invalid();
      let result;
      for (let attempt = 0; attempt < 12; attempt++) {
        const response = await call(
          base + '/transactions/requests/' + encodeURIComponent(requestId),
          { connectionId },
        );
        if (response.id !== requestId) invalid();
        if (response.status === 'completed') {
          result = response.result;
          break;
        }
        if (response.status === 'failed')
          fail(
            '银行暂时无法提供完整交易，现有记录未更改。',
            'finance_provider_transactions_failed',
            502,
          );
        if (response.status !== 'pending') invalid();
        if (attempt < 11) await (options.sleepImpl || delay)(1000);
      }
      if (!result)
        fail('银行交易仍在处理中，请稍后重新读取。', 'finance_provider_transactions_pending', 409);
      const rows = list(result.items);
      if (rows.length > 500 || !result.pagination) invalid();
      for (const row of rows) {
        const id = identifier(row.id);
        if (seen.has(id)) invalid();
        seen.add(id);
        if (row.status === 'pending') continue;
        if (row.status !== 'settled') invalid();
        const amount = minorAmount(row.amount_in_minor, row.currency),
          day = date(row.timestamp).slice(0, 10);
        if (
          row.currency !== account.currency ||
          day < out.transactionRange.from ||
          day > out.transactionRange.to
        )
          invalid();
        out.transactions.push({
          transactionRef: id,
          accountRef: ref,
          occurredOn: day,
          kind: amount.startsWith('-') ? 'expense' : 'income',
          amount: abs(amount),
          currency: row.currency,
          merchant: string(row.description, 'TrueLayer 交易'),
          note: '来源：TrueLayer；按机构借贷方向记录，未推测消费类别。',
        });
      }
      cursor = result.pagination.next_cursor;
      if (!cursor) break;
      if (
        typeof cursor !== 'string' ||
        cursors.has(cursor) ||
        !rows.length ||
        page === PAGE_LIMIT - 1
      )
        invalid();
      cursors.add(cursor);
    }
  }
  return out;
}

export async function startTrueLayerAuthorization(
  config,
  { env, origin, redirectUri, expiresAt, options },
) {
  const allowedCountries = countries(config.countries);
  if (allowedCountries.length !== 1 || allowedCountries[0] !== 'GB')
    fail('TrueLayer Data v3 当前仅支持英国银行。', 'finance_provider_region_unsupported');
  const call = await trueLayer(config, options);
  const data = await call('/v3/data-connections', {
    body: {
      scopes: ['accounts', 'balance', 'transactions'],
      provider_selection: { type: 'user_selected', filter: { countries: allowedCountries } },
      user: {
        name: required(config.userName, '完整姓名', 200),
        email: required(config.userEmail, '电子邮箱', 200),
      },
      user_consent: { type: 'authorization_flow_captured' },
      hosted_page: {
        type: 'authorization_flow',
        return_uri: publicRedirect(redirectUri, origin),
        country_code: allowedCountries[0],
      },
      data_access_type: 'recurring',
    },
  });
  let url;
  try {
    url = new URL(data.hosted_page?.uri);
  } catch {
    invalid();
  }
  if (
    url.username ||
    url.password ||
    url.origin !==
      (env === 'sandbox' ? 'https://app.truelayer-sandbox.com' : 'https://app.truelayer.com') ||
    !['authorization_required', 'authorizing'].includes(data.status)
  )
    invalid();
  return {
    public: { kind: 'redirect', authorizationUrl: url.href, environment: env, expiresAt },
    private: { providerId: 'truelayer', environment: env, connectionId: identifier(data.id) },
  };
}

export async function completeTrueLayerAuthorization(config, input, { pending, now, options }) {
  const connectionId = identifier(pending.connectionId),
    provided = input.connectionId || input.connection_id;
  if (provided && provided !== connectionId)
    fail('本次授权的连接标识不匹配。', 'finance_callback_invalid');
  const call = await trueLayer(config, options);
  connectedAccounts(await call('/v3/connected-accounts', { connectionId }));
  return authorizedConfig('truelayer', config, { connectionId }, now);
}
