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
  integer,
  decimal,
  abs,
  divide,
  date,
  countries,
  jsonRequest,
  snapshot,
  authorization,
  authorizedConfig,
} from './bank-common.mjs';

function plaidProducts(config) {
  const products = required(config.products, '读取产品').split(',');
  if (
    !products.length ||
    products.some(v => !['transactions', 'investments', 'liabilities'].includes(v)) ||
    new Set(products).size !== products.length
  )
    fail('读取产品配置无效。', 'finance_provider_config_invalid');
  return products;
}

function plaid(config, options) {
  const host =
    environment('plaid', config) === 'sandbox' ? 'sandbox.plaid.com' : 'production.plaid.com';
  const headers = {
    'Content-Type': 'application/json',
    'PLAID-CLIENT-ID': required(config.clientId, 'Client ID'),
    'PLAID-SECRET': required(config.secret, 'Secret'),
    'Plaid-Version': '2020-09-14',
  };
  return (path, body) => {
    if (
      ![
        '/link/token/create',
        '/link/token/get',
        '/item/public_token/exchange',
        '/accounts/get',
        '/transactions/sync',
        '/transactions/get',
        '/investments/holdings/get',
        '/liabilities/get',
      ].includes(path)
    )
      invalid();
    return jsonRequest(
      `https://${host}${path}`,
      { method: 'POST', headers, body: JSON.stringify(body) },
      options,
    );
  };
}

function plaidAccount(row, fetchedAt) {
  const credit = ['credit', 'loan'].includes(row.type),
    type = row.type === 'investment' ? 'investment' : row.type === 'depository' ? 'cash' : 'other';
  if (!['credit', 'loan', 'investment', 'depository', 'other'].includes(row.type)) invalid();
  if (
    row.type === 'investment' &&
    row.balances?.margin_loan_amount != null &&
    decimal(row.balances.margin_loan_amount) !== '0'
  )
    fail(
      '此投资账户包含融资余额，当前无法确认净值口径，请使用券商净值报表连接。',
      'finance_provider_margin_unsupported',
      422,
    );
  // available on a credit account is a credit limit, not money owned or owed.
  if (row.balances?.current == null)
    fail('机构未返回账面余额，未将可用额度当作资产。', 'finance_provider_balance_unavailable', 422);
  return {
    accountRef: identifier(row.account_id),
    name: string(row.name, 'Plaid 账户'),
    kind: credit ? 'liability' : 'asset',
    ...(credit
      ? {
          liabilityType:
            row.type === 'credit'
              ? 'credit_card'
              : row.subtype === 'mortgage'
                ? 'mortgage'
                : row.subtype === 'auto'
                  ? 'vehicle_loan'
                  : 'other',
        }
      : { assetType: type }),
    amount: decimal(row.balances.current),
    currency: currency(row.balances.iso_currency_code),
    asOf: row.balances.last_updated_datetime ? date(row.balances.last_updated_datetime) : fetchedAt,
    accountSuffix: string(row.mask),
    sourceName: 'Plaid（机构缓存余额）',
  };
}

export async function readPlaid(config, options) {
  const auth = authorization('plaid', config),
    products = plaidProducts(config),
    call = plaid(config, options),
    out = snapshot('plaid', config, options.now, products.includes('transactions'));
  const response = await call('/accounts/get', { access_token: auth.accessToken });
  out.accounts = unique(
    list(response.accounts).map(row => plaidAccount(row, out.fetchedAt)),
    row => row.accountRef,
  );
  if (!out.accounts.length) fail('本次授权没有可读取账户。', 'finance_provider_no_accounts', 409);
  if (products.includes('investments')) {
    const data = await call('/investments/holdings/get', { access_token: auth.accessToken });
    const investmentAccounts = unique(list(data.accounts), row => identifier(row.account_id));
    for (const latest of investmentAccounts) {
      const index = out.accounts.findIndex(account => account.accountRef === latest.account_id);
      if (index === -1) invalid();
      if (latest.type === 'investment') out.accounts[index] = plaidAccount(latest, out.fetchedAt);
    }
    if (
      out.accounts.some(
        account =>
          account.assetType === 'investment' &&
          !investmentAccounts.some(
            latest => latest.account_id === account.accountRef && latest.type === 'investment',
          ),
      )
    )
      invalid();
    const securities = new Map(
      unique(list(data.securities), s => identifier(s.security_id)).map(s => [s.security_id, s]),
    );
    const types = {
      equity: 'stock',
      etf: 'etf',
      'mutual fund': 'fund',
      'fixed income': 'bond',
      cash: 'cash',
      cryptocurrency: 'crypto',
      derivative: 'other',
    };
    for (const holding of list(data.holdings)) {
      const account = out.accounts.find(a => a.accountRef === holding.account_id),
        security = securities.get(holding.security_id);
      if (!account || !security || account.assetType !== 'investment') invalid();
      const quantity = decimal(holding.quantity);
      out.positions.push({
        positionRef: identifier(holding.security_id),
        accountRef: account.accountRef,
        name: string(security.name, '投资持仓'),
        symbol: string(security.ticker_symbol),
        kind:
          security.type === 'derivative' && security.subtype === 'option'
            ? 'option'
            : types[security.type] || 'other',
        currency: currency(holding.iso_currency_code),
        quantity,
        costPrice: holding.cost_basis == null ? null : divide(holding.cost_basis, quantity),
        marketPrice: holding.institution_price == null ? null : decimal(holding.institution_price),
        marketValue: decimal(holding.institution_value),
        asOf: holding.institution_price_datetime
          ? date(holding.institution_price_datetime)
          : holding.institution_price_as_of
            ? date(holding.institution_price_as_of)
            : out.fetchedAt,
      });
    }
    unique(out.positions, p => p.accountRef + ':' + p.positionRef);
  }
  if (products.includes('liabilities')) {
    const data = await call('/liabilities/get', { access_token: auth.accessToken });
    for (const latest of unique(list(data.accounts), row => identifier(row.account_id))) {
      const index = out.accounts.findIndex(account => account.accountRef === latest.account_id);
      if (index === -1) invalid();
      // This endpoint may include additional account types. Preserve the
      // investment snapshot used with holdings; refresh only its debt balances.
      if (['credit', 'loan'].includes(latest.type))
        out.accounts[index] = plaidAccount(latest, out.fetchedAt);
    }
    if (!data.liabilities || typeof data.liabilities !== 'object') invalid();
    for (const rows of Object.values(data.liabilities)) {
      if (rows == null) continue;
      for (const liability of list(rows)) {
        const account = out.accounts.find(a => a.accountRef === liability.account_id);
        if (!account || account.kind !== 'liability') invalid();
        account.liabilityDetails = {
          nextPaymentDueDate: liability.next_payment_due_date || null,
          minimumPaymentAmount:
            liability.minimum_payment_amount == null
              ? null
              : decimal(liability.minimum_payment_amount),
          lastPaymentAmount:
            liability.last_payment_amount == null ? null : decimal(liability.last_payment_amount),
        };
      }
    }
  }
  if (out.transactionMode === 'snapshot') {
    // /transactions/get alone does not disclose whether the initial 30-day
    // pull or the full historical pull has completed. Check readiness first;
    // this probe is stateless and does not advance a stored sync cursor.
    const ready = await call('/transactions/sync', { access_token: auth.accessToken, count: 1 });
    if (ready.transactions_update_status !== 'HISTORICAL_UPDATE_COMPLETE')
      fail(
        'Plaid 的历史交易仍在准备，完成后才能导入完整区间。',
        'finance_provider_transactions_pending',
        409,
      );
    let offset = 0,
      expected = null;
    const seen = new Set();
    for (let page = 0; page < PAGE_LIMIT; page++) {
      const data = await call('/transactions/get', {
        access_token: auth.accessToken,
        start_date: out.transactionRange.from,
        end_date: out.transactionRange.to,
        options: { count: 500, offset },
      });
      const total = integer(data.total_transactions),
        rows = list(data.transactions);
      if (
        (expected !== null && total !== expected) ||
        total > 50_000 ||
        rows.length > 500 ||
        offset + rows.length > total ||
        (!rows.length && offset < total)
      )
        invalid();
      expected = total;
      for (const row of rows) {
        const id = identifier(row.transaction_id);
        if (seen.has(id)) invalid();
        seen.add(id);
        const account = out.accounts.find(a => a.accountRef === row.account_id);
        if (!account) invalid();
        if (row.pending === true) continue;
        if (row.pending !== false) invalid();
        const amount = decimal(row.amount),
          code = currency(row.iso_currency_code),
          day = date(row.date).slice(0, 10),
          category =
            row.personal_finance_category?.detailed ||
            row.personal_finance_category?.primary ||
            (Array.isArray(row.category) ? row.category.join(' / ') : '');
        if (
          code !== account.currency ||
          day < out.transactionRange.from ||
          day > out.transactionRange.to
        )
          invalid();
        const transfer = ['TRANSFER_IN', 'TRANSFER_OUT', 'LOAN_PAYMENTS'].includes(
          row.personal_finance_category?.primary,
        );
        out.transactions.push({
          transactionRef: id,
          accountRef: row.account_id,
          occurredOn: day,
          kind: transfer ? 'transfer' : amount.startsWith('-') ? 'income' : 'expense',
          amount: abs(amount),
          currency: code,
          merchant: string(row.merchant_name || row.name, 'Plaid 交易'),
          category: string(category),
          note: `来源：Plaid；机构交易类型：${string(row.transaction_type, '未提供')}`,
        });
      }
      offset += rows.length;
      if (offset === total) break;
      if (page === PAGE_LIMIT - 1) invalid();
    }
  }
  return out;
}

export async function startPlaidAuthorization(config, { env, nonce, expiresAt, options }) {
  // Hosted Link owns the HTTPS OAuth return path. A local desktop origin must
  // not be supplied as Plaid's production redirect_uri. No SMS/email delivery.
  const data = await plaid(config, options)('/link/token/create', {
    user: { client_user_id: nonce },
    client_name: 'SecondU',
    products: plaidProducts(config),
    country_codes: countries(config.countryCodes),
    language: 'en',
    hosted_link: { is_mobile_app: false, url_lifetime_seconds: 600 },
  });
  let url;
  try {
    url = new URL(data.hosted_link_url);
  } catch {
    invalid();
  }
  if (
    url.origin !== 'https://secure.plaid.com' ||
    !url.pathname.startsWith('/hl/') ||
    url.username ||
    url.password
  )
    invalid();
  return {
    public: {
      kind: 'hosted_link',
      authorizationUrl: url.href,
      environment: env,
      expiresAt: data.expiration || expiresAt,
    },
    private: {
      providerId: 'plaid',
      environment: env,
      linkToken: required(data.link_token, 'Link Token'),
    },
  };
}

export async function completePlaidAuthorization(config, { pending, now, options }) {
  const call = plaid(config, options),
    linkToken = required(pending.linkToken, '本次授权'),
    session = await call('/link/token/get', { link_token: linkToken });
  if (session.link_token !== linkToken) invalid();
  const sameValues = (left, right) =>
    Array.isArray(left) && JSON.stringify([...left].sort()) === JSON.stringify([...right].sort());
  if (
    !sameValues(session.metadata?.initial_products, plaidProducts(config)) ||
    !sameValues(session.metadata?.country_codes, countries(config.countryCodes)) ||
    session.metadata?.client_name !== 'SecondU'
  )
    invalid();
  const sessions = list(session.link_sessions),
    results = [];
  for (const item of sessions) {
    identifier(item.link_session_id);
    if (!item.finished_at) continue;
    date(item.finished_at);
    date(item.started_at);
    if (Date.parse(item.finished_at) < Date.parse(item.started_at)) invalid();
    for (const result of list(item.results?.item_add_results || [])) {
      if (
        !list(result.accounts).length ||
        result.accounts.some(account => !account.id) ||
        !result.institution?.institution_id
      )
        invalid();
      results.push(required(result.public_token, '授权结果'));
    }
  }
  if (results.length > 1)
    fail('本次授权返回多个银行连接，请分别连接一个机构。', 'finance_provider_multiple_items', 409);
  if (!results.length) {
    if (!sessions.length || sessions.some(item => !item.finished_at))
      fail(
        '银行授权尚未完成，请在授权页完成后继续。',
        'finance_provider_authorization_pending',
        409,
      );
    fail(
      '银行授权已结束但未成功连接账户，请重新开始。',
      'finance_provider_authorization_incomplete',
      409,
    );
  }
  const data = await call('/item/public_token/exchange', { public_token: results[0] });
  return authorizedConfig(
    'plaid',
    config,
    { accessToken: required(data.access_token, '访问令牌'), itemId: identifier(data.item_id) },
    now,
  );
}
